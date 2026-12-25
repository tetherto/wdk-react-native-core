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
 * Account Service
 *
 * Handles account method calls through the worklet.
 * This service provides a generic interface for calling account methods
 * like getBalance, getTokenBalance, signMessage, signTransaction, etc.
 */

import { getWalletStore } from '../store/walletStore'
import { validateAccountIndex, validateNetworkName } from '../utils/validation'
import { DefaultAccountMethods } from '../types/accountMethods'
import { handleServiceError } from '../utils/errorHandling'
import { requireInitialized } from '../utils/storeHelpers'
import { safeStringify } from '../utils/jsonUtils'
import { workletResponseSchema } from '../utils/schemas'
import { convertBigIntToString } from '../utils/balanceUtils'

/**
 * Throws if `walletId` is no longer the active wallet.
 *
 * The worklet runs a call on whichever wallet it has loaded, so this has to be
 * the last thing before `hrpc.callMethod`, with no `await` in between.
 */
function assertWalletIsActive(walletId: string, methodName: string): void {
  if (getWalletStore().getState().activeWalletId !== walletId) {
    throw new Error(`${methodName} was not run because the active wallet has changed`)
  }
}

/**
 * Account Service
 *
 * Provides methods for calling account operations through the worklet.
 */
export class AccountService {
  /**
   * Calls an account method on whichever wallet is loaded when the call runs.
   * Use callAccountMethodForWallet for anything that must not run on another wallet.
   */
  static async callAccountMethod<M extends keyof DefaultAccountMethods>(
    network: string,
    accountIndex: number,
    methodName: M,
    ...args: DefaultAccountMethods[M]['params']
  ): Promise<DefaultAccountMethods[M]['result']>

  static async callAccountMethod(
    network: string,
    accountIndex: number,
    methodName: string,
    ...args: unknown[]
  ): Promise<unknown> {
    return this.runAccountMethod(null, network, accountIndex, methodName, args)
  }

  /**
   * Calls an account method only if `walletId` is still the active wallet once
   * the worklet is ready. Throws without calling the worklet otherwise.
   */
  static async callAccountMethodForWallet<M extends keyof DefaultAccountMethods>(
    walletId: string,
    network: string,
    accountIndex: number,
    methodName: M,
    ...args: DefaultAccountMethods[M]['params']
  ): Promise<DefaultAccountMethods[M]['result']>

  static async callAccountMethodForWallet(
    walletId: string,
    network: string,
    accountIndex: number,
    methodName: string,
    ...args: unknown[]
  ): Promise<unknown> {
    return this.runAccountMethod(walletId, network, accountIndex, methodName, args)
  }

  private static async runAccountMethod(
    walletId: string | null,
    network: string,
    accountIndex: number,
    methodName: string,
    args: unknown[],
  ): Promise<unknown> {
    if (typeof methodName !== 'string' || methodName.trim().length === 0) {
      throw new Error('methodName must be a non-empty string')
    }

    validateNetworkName(network)
    validateAccountIndex(accountIndex)

    const hrpc = await requireInitialized()

    let argsString: string | undefined = undefined
    if (args !== undefined && args !== null) {
      argsString = safeStringify(args)
    }

    try {
      if (walletId !== null) {
        assertWalletIsActive(walletId, methodName)
      }

      const response = await hrpc.callMethod({
        methodName: String(methodName),
        network,
        accountIndex,
        args: argsString,
      })

      // Validate response structure
      const validatedResponse = workletResponseSchema.parse(response)

      if (!validatedResponse.result) {
        throw new Error(`Method ${methodName} returned no result`)
      }

      let parsed

      try {
        parsed = JSON.parse(validatedResponse.result)
      } catch (error) {
        throw new Error(
          `Failed to parse result from ${methodName}: ${error instanceof Error ? error.message : String(error)}`,
        )
      }

      if (methodName === 'getBalance' || methodName === 'getTokenBalance') {
        if (typeof parsed !== 'string' || !/^\d+$/.test(parsed)) {
          throw new Error(`Invalid balance format: ${parsed}`)
        }
      }

      return convertBigIntToString(parsed)
    } catch (error) {
      handleServiceError(
        error,
        'AccountService',
        `callAccountMethod:${String(methodName)}`,
        {
          network,
          accountIndex,
          methodName,
          silent: methodName === 'getTokenBalances'
        },
      )
    }
  }

  /**
   * Calls a protocol method only if `walletId` is still the active wallet once
   * the worklet is ready. Throws without calling the worklet otherwise.
   */
  static async callProtocolMethod(
    walletId: string,
    network: string,
    accountIndex: number,
    methodName: string,
    protocolType: string,
    protocolName: string,
    ...args: unknown[]
  ): Promise<unknown> {
    if (typeof methodName !== 'string' || methodName.trim().length === 0) {
      throw new Error('methodName must be a non-empty string')
    }

    validateNetworkName(network)
    validateAccountIndex(accountIndex)

    const hrpc = await requireInitialized()

    let argsString: string | undefined = undefined
    if (args !== undefined && args !== null) {
      argsString = safeStringify(args)
    }

    const optionsString = safeStringify({ protocolType, protocolName })

    try {
      assertWalletIsActive(walletId, methodName)

      const response = await hrpc.callMethod({
        methodName: String(methodName),
        network,
        accountIndex,
        args: argsString,
        options: optionsString,
      })

      const validatedResponse = workletResponseSchema.parse(response)

      if (!validatedResponse.result) {
        throw new Error(`Protocol method ${methodName} returned no result`)
      }

      let parsed
      try {
        parsed = JSON.parse(validatedResponse.result)
      } catch (error) {
        throw new Error(
          `Failed to parse result from ${methodName}: ${error instanceof Error ? error.message : String(error)}`,
        )
      }

      return convertBigIntToString(parsed)
    } catch (error) {
      handleServiceError(
        error,
        'AccountService',
        `callProtocolMethod:${String(methodName)}`,
        { network, accountIndex, methodName },
      )
    }
  }
}
