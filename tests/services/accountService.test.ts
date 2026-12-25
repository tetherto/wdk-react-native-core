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
 * Tests for AccountService
 * 
 * Tests account method calls through the worklet
 */

import { AccountService } from '../../src/services/accountService'
import { getWalletStore } from '../../src/store/walletStore'
import { getWorkletStore } from '../../src/store/workletStore'

// Mock stores
jest.mock('../../src/store/workletStore', () => ({
  getWorkletStore: jest.fn(),
}))
jest.mock('../../src/store/walletStore', () => ({
  getWalletStore: jest.fn(),
}))

describe('AccountService', () => {
  let mockWorkletStore: any
  let mockHRPC: any
  let activeWalletId: string | null

  beforeEach(() => {
    jest.clearAllMocks()

    activeWalletId = 'wallet-a'
    ;(getWalletStore as jest.Mock).mockReturnValue({
      getState: () => ({ activeWalletId }),
    })

    // Setup mock HRPC
    mockHRPC = {
      callMethod: jest.fn(),
    }

    // Setup mock worklet store
    mockWorkletStore = {
      getState: jest.fn(() => ({
        isInitialized: true,
        hrpc: mockHRPC,
        isWorkletStartedPromise: { promise: Promise.resolve() },
        isWorkletInitializedPromise: { promise: Promise.resolve() },
        wdkConfigs: {}
      })),
    }

    // Setup store mocks
    ;(getWorkletStore as jest.Mock).mockReturnValue(mockWorkletStore)
  })

  describe('callAccountMethod', () => {
    it('should call method and return result', async () => {
      const mockResult = '1000000000000000000'
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(mockResult),
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'getBalance'
      )

      expect(result).toBe(mockResult)
      expect(mockHRPC.callMethod).toHaveBeenCalledWith({
        methodName: 'getBalance',
        network: 'ethereum',
        accountIndex: 0,
        args: '[]',
      })
    })

    it('should handle method with arguments', async () => {
      const mockArgs = { message: 'Hello World' }
      const mockResult = { signature: '0x123' }
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(mockResult),
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'signMessage',
        mockArgs
      )

      expect(result).toEqual(mockResult)
      expect(mockHRPC.callMethod).toHaveBeenCalledWith({
        methodName: 'signMessage',
        network: 'ethereum',
        accountIndex: 0,
        args: JSON.stringify([mockArgs]),
      })
    })

    it('should handle array arguments for multi-param methods', async () => {
      const mockArgs = [
        { recipient: '0x123', amount: '1000', token: '0x123' }
      ]
      const mockResult = { txHash: '0x456' }
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(mockResult),
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'transfer',
        {
          recipient: '0x123',
          amount: '1000',
          token: '0x123'
        }
      )

      expect(result).toEqual(mockResult)
      expect(mockHRPC.callMethod).toHaveBeenCalledWith({
        methodName: 'transfer',
        network: 'ethereum',
        accountIndex: 0,
        args: JSON.stringify(mockArgs),
      })
    })

    it('should convert BigInt values to strings', async () => {
      // getBalance returns a string, not an object
      const mockResult = '1000000000000000000'
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(mockResult),
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'getBalance'
      )

      expect(result).toBe('1000000000000000000')
    })

    it('should convert BigInt in nested objects', async () => {
      // Test with signMessage which can return an object
      const mockResult = {
        data: {
          balance: BigInt('1000000000000000000'),
          nested: {
            amount: BigInt('2000000000000000000'),
          },
        },
      }
      const jsonString = JSON.stringify(
        mockResult,
        (_, value) => (typeof value === 'bigint' ? value.toString() : value)
      )
      mockHRPC.callMethod.mockResolvedValue({
        result: jsonString,
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'signMessage',
        { message: 'test' }
      )

      expect(result).toEqual({
        data: {
          balance: '1000000000000000000',
          nested: {
            amount: '2000000000000000000',
          },
        },
      })
    })

    it('should convert BigInt in arrays', async () => {
      // Test with signTransaction which can return an object with arrays
      const mockResult = {
        balances: ['1000000000000000000', '2000000000000000000'],
      }
      // Simulate BigInt in response by using a custom replacer
      const jsonString = JSON.stringify(
        {
          balances: [BigInt('1000000000000000000'), BigInt('2000000000000000000')],
        },
        (_, value) => (typeof value === 'bigint' ? value.toString() : value)
      )
      mockHRPC.callMethod.mockResolvedValue({
        result: jsonString,
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'signTransaction',
        { transaction: {} }
      )

      expect(result).toEqual({
        balances: ['1000000000000000000', '2000000000000000000'],
      })
    })

    it('should validate methodName', async () => {
      await expect(
        AccountService.callAccountMethod('ethereum', 0, '', null)
      ).rejects.toThrow('methodName must be a non-empty string')

      await expect(
        AccountService.callAccountMethod('ethereum', 0, '   ', null)
      ).rejects.toThrow('methodName must be a non-empty string')
    })

    it('should accept various method names', async () => {
      const methods = [
        'getAddress',
        'getBalance',
        'getTokenBalance',
        'signMessage',
        'signTransaction',
        'sendTransaction',
      ]

      for (const method of methods) {
        // getBalance and getTokenBalance return strings, others can return objects
        const mockResult = (method === 'getBalance' || method === 'getTokenBalance')
          ? '1000000000000000000'
          : { success: true }
        mockHRPC.callMethod.mockResolvedValue({
          result: JSON.stringify(mockResult),
        })

        await expect(
          AccountService.callAccountMethod('ethereum', 0, method, null)
        ).resolves.toBeDefined()
      }
    })

    it('should use safeStringify for args', async () => {
      const mockArgs = { test: 'value' }
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify({ success: true }),
      })

      await AccountService.callAccountMethod(
        'ethereum',
        0,
        'signMessage',
        mockArgs
      )

      expect(mockHRPC.callMethod).toHaveBeenCalledWith({
        methodName: 'signMessage',
        network: 'ethereum',
        accountIndex: 0,
        args: JSON.stringify([mockArgs]),
      })
    })

    it('should reject circular references in args', async () => {
      const circular: any = { a: 1 }
      circular.self = circular

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'signMessage', circular)
      ).rejects.toThrow('circular references')
    })

    it('should validate balance response format', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify('invalid-balance-format'),
      })

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow('Invalid balance format')
    })

    it('should accept valid balance response format', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify('1000000000000000000'),
      })

      const result = await AccountService.callAccountMethod(
        'ethereum',
        0,
        'getBalance'
      )

      expect(result).toBe('1000000000000000000')
    })

    it('should validate network name', async () => {
      await expect(
        AccountService.callAccountMethod('', 0, 'getBalance')
      ).rejects.toThrow(/network.*non-empty|Network name must contain only|String must contain at least 1 character/)
    })

    it('should validate account index', async () => {
      await expect(
        AccountService.callAccountMethod('ethereum', -1, 'getBalance')
      ).rejects.toThrow(/accountIndex.*non-negative|Number must be greater than or equal to 0|expected number to be ?>=0/i)
    })

    it('should throw error if WDK not initialized', async () => {
      const p1 = Promise.reject(new Error('not started'))
      const p2 = Promise.reject(new Error('not initialized'))
      p1.catch(() => {}) // suppress unhandled rejection — service only awaits p1
      p2.catch(() => {}) // suppress unhandled rejection — never awaited when p1 rejects

      mockWorkletStore.getState = jest.fn(() => ({
        isInitialized: false,
        hrpc: null,
        isWorkletStartedPromise: { promise: p1 },
        isWorkletInitializedPromise: { promise: p2 },
        wdkConfigs: {}
      }))

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow('WDK not initialized')
    })

    it('should throw error if HRPC not available', async () => {
      mockWorkletStore.getState = jest.fn(() => ({
        isInitialized: true,
        hrpc: null,
      }))

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow('WDK not initialized')
    })

    it('should throw error if method returns no result', async () => {
      // workletResponseSchema requires result to be a string, so we need to mock a response that fails schema validation
      mockHRPC.callMethod.mockResolvedValue({
        result: null,
      })

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow(/Method getBalance returned no result|expected string/i)
    })

    it('should throw invalid balance format if getBalance result is null', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(null),
      })

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow('Invalid balance format: null')
    })

    it('should resolve to null when a non-balance method returns null (e.g. unconfirmed tx block height)', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(null),
      })

      await expect(
        AccountService.callAccountMethod('bitcoin', 0, 'getAddress')
      ).resolves.toBeNull()
    })

    it('should throw error if JSON parsing fails', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: 'invalid json',
      })

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow('Failed to parse result from getBalance')
    })

    it('should handle worklet call errors', async () => {
      mockHRPC.callMethod.mockRejectedValue(new Error('Worklet error'))

      await expect(
        AccountService.callAccountMethod('ethereum', 0, 'getBalance')
      ).rejects.toThrow()
    })
  })

  describe('callAccountMethodForWallet', () => {
    const send = () =>
      AccountService.callAccountMethodForWallet('wallet-a', 'ethereum', 0, 'sendTransaction', {
        to: '0x123',
        value: '1',
      })

    it('should call the method when the wallet is still active', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify({ hash: '0xabc', fee: '1' }),
      })

      await expect(send()).resolves.toEqual({ hash: '0xabc', fee: '1' })
      expect(mockHRPC.callMethod).toHaveBeenCalledWith({
        methodName: 'sendTransaction',
        network: 'ethereum',
        accountIndex: 0,
        args: JSON.stringify([{ to: '0x123', value: '1' }]),
      })
    })

    it.each(['wallet-b', null])('should not call the worklet when the active wallet is %s', async (id) => {
      activeWalletId = id

      await expect(send()).rejects.toThrow(
        'sendTransaction was not run because the active wallet has changed'
      )
      expect(mockHRPC.callMethod).not.toHaveBeenCalled()
    })

    it('should not call the worklet when the wallet changes while waiting for it', async () => {
      let ready!: () => void
      const state = mockWorkletStore.getState()
      state.isWorkletInitializedPromise = { promise: new Promise<void>((resolve) => { ready = resolve }) }
      mockWorkletStore.getState.mockReturnValue(state)

      const pending = send()
      activeWalletId = 'wallet-b'
      ready()

      await expect(pending).rejects.toThrow('the active wallet has changed')
      expect(mockHRPC.callMethod).not.toHaveBeenCalled()
    })
  })

  describe('callProtocolMethod', () => {
    it('should not call the worklet when the active wallet has changed', async () => {
      activeWalletId = 'wallet-b'

      await expect(
        AccountService.callProtocolMethod('wallet-a', 'ethereum', 0, 'swap', 'swap', 'velora', {})
      ).rejects.toThrow('swap was not run because the active wallet has changed')
      expect(mockHRPC.callMethod).not.toHaveBeenCalled()
    })

    it('should resolve to null when the method returns null', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: JSON.stringify(null),
      })

      await expect(
        AccountService.callProtocolMethod('wallet-a', 'bitcoin', 0, 'getTransactionBlockHeight', 'lending', 'aave', 'txid')
      ).resolves.toBeNull()
    })

    it('should throw error if JSON parsing fails', async () => {
      mockHRPC.callMethod.mockResolvedValue({
        result: 'invalid json',
      })

      await expect(
        AccountService.callProtocolMethod('wallet-a', 'bitcoin', 0, 'getTransactionBlockHeight', 'lending', 'aave', 'txid')
      ).rejects.toThrow('Failed to parse result from getTransactionBlockHeight')
    })
  })
})

