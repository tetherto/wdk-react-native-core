// Copyright 2026 Tether Operations Limited
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.


/**
 * useAccount and useProtocol calls that outlive the wallet they were made for.
 * AccountService and the readiness check are real; only the stores and the RPC are fakes.
 */

import { act, renderHook } from '@testing-library/react-native'
import { create } from 'zustand'
import { useAccount } from '../../src/hooks/useAccount'
import { useProtocol } from '../../src/hooks/useProtocol'
import { getWalletStore } from '../../src/store/walletStore'
import { getWorkletStore } from '../../src/store/workletStore'
import { createResolvablePromise } from '../../src/utils/promise'

jest.mock('../../src/store/walletStore', () => ({ getWalletStore: jest.fn() }))
jest.mock('../../src/store/workletStore', () => ({ getWorkletStore: jest.fn() }))
jest.mock('../../src/utils/logger')

const nativeAsset = { isNative: () => true, getContractAddress: () => null } as any
const tokenAsset = { isNative: () => false, getContractAddress: () => '0xtoken' } as any

describe('calls made for a wallet that is no longer active', () => {
  let walletStore: any
  let workletStore: any
  // What the worklet ran, and which wallet it had loaded at the time.
  let ran: string[]
  let loadedWallet: string

  const addressesFor = (walletId: string) => ({
    [walletId]: { ethereum: { 0: `${walletId}-address` } },
  })

  // Same store changes, in the same order, as useWalletManager's lock and unlock.
  const lock = () => {
    workletStore.setState({
      isInitialized: false,
      isWorkletInitializedPromise: createResolvablePromise<boolean>(),
    })
    walletStore.setState({ addresses: {}, activeWalletId: null })
  }
  const startUnlock = (walletId: string) => {
    walletStore.setState({ activeWalletId: walletId })
  }
  const finishUnlock = (walletId: string) => {
    loadedWallet = walletId
    workletStore.setState({ isInitialized: true })
    workletStore.getState().isWorkletInitializedPromise.resolve(true)
    walletStore.setState({ addresses: addressesFor(walletId) })
  }
  const switchTo = (walletId: string) =>
    act(async () => {
      lock()
      startUnlock(walletId)
      finishUnlock(walletId)
    })

  beforeEach(() => {
    ran = []
    loadedWallet = 'wallet-a'
    const callMethod = async ({ methodName }: { methodName: string }) => {
      if (methodName === 'getAddress') {
        return { result: JSON.stringify(`${loadedWallet}-address`) }
      }
      ran.push(`${methodName} on ${loadedWallet}`)
      return { result: JSON.stringify({ hash: '0xabc', fee: '1' }) }
    }

    const started = createResolvablePromise<boolean>()
    const initialized = createResolvablePromise<boolean>()
    started.resolve(true)
    initialized.resolve(true)

    walletStore = create(() => ({
      activeWalletId: 'wallet-a',
      addresses: addressesFor('wallet-a'),
      walletLoading: {},
    }))
    workletStore = create(() => ({
      isInitialized: true,
      hrpc: { callMethod },
      wdkConfigs: {},
      isWorkletStartedPromise: started,
      isWorkletInitializedPromise: initialized,
    }))
    ;(getWalletStore as jest.Mock).mockReturnValue(walletStore)
    ;(getWorkletStore as jest.Mock).mockReturnValue(workletStore)
  })

  const renderAccount = () =>
    renderHook(() => useAccount<any>({ network: 'ethereum', accountIndex: 0 })).result

  const accountCalls: Array<[string, (account: any) => Promise<unknown>]> = [
    ['send of a native coin', (a) => a.send({ to: '0x1', asset: nativeAsset, amount: '1' })],
    ['send of a token', (a) => a.send({ to: '0x1', asset: tokenAsset, amount: '1' })],
    ['sign', (a) => a.sign('hello')],
    ['verify', (a) => a.verify('hello', '0xsig')],
    ['estimateFee of a native coin', (a) => a.estimateFee({ to: '0x1', asset: nativeAsset, amount: '1' })],
    ['estimateFee of a token', (a) => a.estimateFee({ to: '0x1', asset: tokenAsset, amount: '1' })],
    ['an extension method', (a) => a.extension().approve({ amount: '1' })],
  ]

  it.each(accountCalls)('should refuse %s after a switch', async (_name, call) => {
    const account = renderAccount()
    const madeForWalletA = account.current

    await switchTo('wallet-b')

    const outcome = await call(madeForWalletA).catch((error) => error)

    expect(ran).toEqual([])
    expect(outcome.message).toContain('the active wallet has changed')
  })

  it('should refuse a send that was waiting while the wallet was switched', async () => {
    const account = renderAccount()
    const { send } = account.current

    act(() => {
      lock()
      startUnlock('wallet-b')
    })
    const pending = send({ to: '0x1', asset: nativeAsset, amount: '1' }).catch((error) => error)
    await act(async () => finishUnlock('wallet-b'))
    const outcome = await pending

    expect(ran).toEqual([])
    expect((outcome as Error).message).toContain('the active wallet has changed')
  })

  it('should send from the new wallet through the current account', async () => {
    const account = renderAccount()
    await switchTo('wallet-b')

    await expect(
      account.current.send({ to: '0x1', asset: nativeAsset, amount: '1' })
    ).resolves.toEqual({ success: true, hash: '0xabc', fee: '1' })
    expect(ran).toEqual(['sendTransaction on wallet-b'])
  })

  it('should run a waiting send once the same wallet is unlocked again', async () => {
    const account = renderAccount()
    const { send } = account.current

    act(() => {
      lock()
      startUnlock('wallet-a')
    })
    const pending = send({ to: '0x1', asset: nativeAsset, amount: '1' })
    await act(async () => finishUnlock('wallet-a'))

    await expect(pending).resolves.toMatchObject({ success: true })
    expect(ran).toEqual(['sendTransaction on wallet-a'])
  })

  it('should refuse a protocol call after a switch', async () => {
    const { result } = renderHook(() =>
      useProtocol<any>({
        network: 'ethereum',
        accountIndex: 0,
        protocolType: 'swap',
        protocolName: 'velora',
      })
    )
    const madeForWalletA = result.current

    await switchTo('wallet-b')

    const outcome = await madeForWalletA.swap({}).catch((error: Error) => error)

    expect(ran).toEqual([])
    expect(outcome.message).toContain('the active wallet has changed')
  })
})
