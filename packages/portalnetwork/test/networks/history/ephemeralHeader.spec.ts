import type { BlockHeader, JSONRPCBlock } from '@ethereumjs/block'
import { createBlockFromRPC, createBlockHeader } from '@ethereumjs/block'
import { bytesToHex, hexToBytes } from '@ethereumjs/util'
import { assert, beforeAll, describe, it } from 'vitest'
import {
  EphemeralHeaderPayload,
  type HistoryNetwork,
  HistoryNetworkContentType,
  HistoryRadius,
  PingPongPayloadExtensions,
  createPortalNetwork,
  getContentKey,
  getEphemeralHeaderDbKey,
} from '../../../src/index.js'
import latestBlocks from './testData/latest3Blocks.json'

describe('ephemeral header handling', () => {
  let headers: BlockHeader[]
  let headerPayload: Uint8Array
  let contentKey: Uint8Array
  beforeAll(() => {
    headers = []
    headers.push(
      createBlockFromRPC(latestBlocks[0] as JSONRPCBlock, [], { setHardfork: true }).header,
    )
    headers.push(
      createBlockFromRPC(latestBlocks[1] as JSONRPCBlock, [], { setHardfork: true }).header,
    )
    headers.push(
      createBlockFromRPC(latestBlocks[2] as JSONRPCBlock, [], { setHardfork: true }).header,
    )
    headerPayload = EphemeralHeaderPayload.serialize(headers.map((h) => h.serialize()))
    contentKey = getContentKey(HistoryNetworkContentType.EphemeralHeaderFindContent, {
      blockHash: headers[0].hash(),
      ancestorCount: headers.length - 1,
    })
  })
  it('should be able to store a valid ephemeral header payload', async () => {
    const node = await createPortalNetwork({})
    const network = node.network()['0x500b']

    await network!.store(contentKey, headerPayload)
    const storedHeaderPayload = await network?.get(getEphemeralHeaderDbKey(headers[0].hash()))
    assert.deepEqual(hexToBytes(storedHeaderPayload! as `0x${string}`), headers[0].serialize())
    assert.deepEqual(
      network!.ephemeralHeaderIndex.getByKey(headers[1].number),
      bytesToHex(headers[1].hash()),
    )
  })
  it('should produce the correct HISTORY_RADIUS ping payload', async () => {
    const node = await createPortalNetwork({})
    const network = node.network()['0x500b']
    await network?.store(contentKey, headerPayload)
    const payload = network!.pingPongPayload(PingPongPayloadExtensions.HISTORY_RADIUS_PAYLOAD)
    assert.equal(HistoryRadius.deserialize(payload).ephemeralHeadersCount, 3)
  })
  it('should store and serve a payload with the maximum ancestorCount of 255', async () => {
    // Chain of 256 headers, newest first, each linked to the next by its parent hash
    const chain: BlockHeader[] = [createBlockHeader({ number: 1n }, { setHardfork: true })]
    for (let i = 1; i < 256; i++) {
      chain.unshift(
        createBlockHeader(
          { number: BigInt(i + 1), parentHash: chain[0].hash() },
          { setHardfork: true },
        ),
      )
    }
    const maxContentKey = getContentKey(HistoryNetworkContentType.EphemeralHeaderFindContent, {
      blockHash: chain[0].hash(),
      ancestorCount: 255,
    })
    const node = await createPortalNetwork({})
    const network = node.network()['0x500b'] as HistoryNetwork
    await network.store(
      maxContentKey,
      EphemeralHeaderPayload.serialize(chain.map((h) => h.serialize())),
    )
    const served = EphemeralHeaderPayload.deserialize(
      await network.assembleEphemeralHeadersPayload(chain[0].hash(), 255),
    )
    assert.equal(served.length, 256)
    assert.deepEqual(served[255], chain[255].serialize())
  })
})
