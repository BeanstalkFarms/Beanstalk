Executed on October 13, 2024 at 02:54 UTC on Arbitrum One.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

1. **Arbitrum block timing.** Use Arbitrum block numbers for the [Morning](https://docs.bean.money/almanac/protocol/glossary#morning) Auction and Generalized [Convert](https://docs.bean.money/almanac/protocol/glossary#convert) capacity.
2. **Unripe Convert quotes.** Correct the quoted output for a Convert from [Unripe LP](https://docs.bean.money/almanac/protocol/glossary#unripe-assets) to Unripe Bean.
3. **Seed Gauge updates.** Let the [Seed Gauge System](https://docs.bean.money/almanac/protocol/glossary#seed-gauge-system) update even when a whitelisted Well holds fewer than 1,000 [Beans](https://docs.bean.money/almanac/protocol/glossary#bean).
4. **Pump reserve resets.** Upgrade whitelisted [Basin Wells](https://docs.basin.exchange/) to Multi Flow Pump v1.2.1 so their stored reserves reset correctly when liquidity goes to zero.
5. **Constant Product rate precision.** Upgrade the applicable Wells to Constant Product 2 v1.2.1 so their rate calculation handles extreme reserve values.

## Links

- [Implementation PR](https://github.com/BeanstalkFarms/Beanstalk/pull/1148)
- [Implementation commit a26664dd64ca39bdc1db98355736363f29a9fc06](https://github.com/BeanstalkFarms/Beanstalk/commit/a26664dd64ca39bdc1db98355736363f29a9fc06)
- [Diamond Cut Transaction](https://arbiscan.io/tx/0x83f77c3b44e76d3cd23472fc17da4641eadb35e270108ea3e2d9b58ac5c17765)
- [Original EBIP-19](https://github.com/BeanstalkFarms/Beanstalk-Governance-Proposals/blob/5bc5fb2586572e3dc87f5347f4dfb17c0cf714f4/bip/ebip/ebip-19-misc-bug-fixes-2.md)
- [Arbitrum block numbering](https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/block-numbers-and-time)

## Problems

### 1. Arbitrum block timing

Solidity’s `block.number` on Arbitrum tracked an approximate Ethereum block number. The Morning Auction could extend through an entire [Season](https://docs.bean.money/almanac/protocol/glossary#season), and Generalized Convert usage could be counted against the same capacity across multiple Arbitrum blocks.

### 2. Unripe Convert quotes

The output getter quoted the wrong number of Unripe Beans for a Convert from Unripe LP.

### 3. Seed Gauge updates

A whitelisted Well with fewer than 1,000 Beans could stop updates to [Gauge Points](https://docs.bean.money/almanac/protocol/glossary#gauge-points) and [Seeds](https://docs.bean.money/almanac/protocol/glossary#seeds) for every whitelisted LP token. This could happen when a newly whitelisted Well started with little liquidity.

### 4. Pump reserve resets

Multi Flow Pump v1.2 could retain incorrect reserve values after a Well went from positive reserves to zero.

### 5. Constant Product rate precision

The Constant Product 2 rate calculation could fail at the maximum reserve value.

## Solutions

### 1. Arbitrum block timing

Measure the Morning Auction and Generalized Convert capacity using Arbitrum blocks. The auction advances on the chain where Farmers [Sow](https://docs.bean.money/almanac/protocol/glossary#sow), and Convert capacity is accounted for per Arbitrum block.

### 2. Unripe Convert quotes

Correct the read-only quote so it reports the expected Unripe Bean output for the requested Unripe LP input.

### 3. Seed Gauge updates

Remove the 1,000-Bean condition that froze the Gauge for all whitelisted LP tokens.

### 4. Pump reserve resets

Upgrade the Pump on each whitelisted Well to v1.2.1. Its stored reserves reset correctly when the Well’s reserves go to zero.

### 5. Constant Product rate precision

Use Constant Product 2 v1.2.1 in the whitelisted Wells that use the Constant Product 2 Well Function. Its rate calculation uses higher-precision arithmetic.

## Rationale

### 1. Arbitrum block timing

Using the same block clock as the transactions gives Farmers the intended auction progression and prevents earlier Arbitrum blocks from consuming the capacity intended for a later block.

### 2. Unripe Convert quotes

A correct quote lets Farmers evaluate a Convert before submitting it.

### 3. Seed Gauge updates

A newly whitelisted or lightly funded Well should not freeze incentives for [Farmers](https://docs.bean.money/almanac/protocol/glossary#farmers) with [Deposits](https://docs.bean.money/almanac/protocol/glossary#deposit) in unrelated Wells.

### 4. Pump reserve resets

Resetting stored reserves gives subsequent oracle observations the correct starting state after liquidity returns.

### 5. Constant Product rate precision

A wider usable reserve range reduces rate-calculation failures in the Wells that depend on that calculation.

## Contract Changes

### Initialization

The Diamond cut called `InitMultiFlowPumpUpgrade.init()` at [`0xF48B9F669EB7b40e46CDDCf04B1c6f07E2458C1F`](https://arbiscan.io/address/0xF48B9F669EB7b40e46CDDCf04B1c6f07E2458C1F#code). The initializer upgraded the whitelisted Wells, synced their reserves, and cleared the existing Well oracle snapshots. [Initializer source](https://github.com/BeanstalkFarms/Beanstalk/blob/a26664dd64ca39bdc1db98355736363f29a9fc06/protocol/contracts/beanstalk/init/InitMultFlowPumpUpgrade.sol)

### Facet Changes

| Facet | Action | Previous Implementation | New Implementation |
| --- | --- | --- | --- |
| `SeasonFacet` | Replace | [`0x40c8688969c91290311314fbB2f10156b43Fbe4B`](https://arbiscan.io/address/0x40c8688969c91290311314fbB2f10156b43Fbe4B#code) | [`0x64504c8b23350FEEebd5BB978633C0CfFfb9D536`](https://arbiscan.io/address/0x64504c8b23350FEEebd5BB978633C0CfFfb9D536#code) |
| `SeasonGettersFacet` | Add and replace selectors | [`0xfe15fe467d06Ce19d20709eAE9E24B3bD8309132`](https://arbiscan.io/address/0xfe15fe467d06Ce19d20709eAE9E24B3bD8309132#code) | [`0xdB9882aaAC47Fc1D62942951311704FDDf531ebd`](https://arbiscan.io/address/0xdB9882aaAC47Fc1D62942951311704FDDf531ebd#code) |
| `ConvertFacet` | Replace | [`0x242A339C73d3b373a91C157865B36a1480ec3b09`](https://arbiscan.io/address/0x242A339C73d3b373a91C157865B36a1480ec3b09#code) | [`0xcE333Cc99C477A7d96FDe73905e0B3576e86b321`](https://arbiscan.io/address/0xcE333Cc99C477A7d96FDe73905e0B3576e86b321#code) |
| `ConvertGettersFacet` | Add and replace selectors | [`0x999A04B54a386b1C68A9Be926AF0200F2C49A47A`](https://arbiscan.io/address/0x999A04B54a386b1C68A9Be926AF0200F2C49A47A#code) | [`0x6eF9cC52Eb37e0dE9592960c0c894a1000ac7dDf`](https://arbiscan.io/address/0x6eF9cC52Eb37e0dE9592960c0c894a1000ac7dDf#code) |
| `PipelineConvertFacet` | Replace | [`0x6B1B5E5cef71f0cC65d32B67D8794F58faD491a3`](https://arbiscan.io/address/0x6B1B5E5cef71f0cC65d32B67D8794F58faD491a3#code) | [`0xA047EAD9719dE8B030a10dd3d152518db7cf0099`](https://arbiscan.io/address/0xA047EAD9719dE8B030a10dd3d152518db7cf0099#code) |
| `FieldFacet` | Replace | [`0xa9085918d5632EA12BA91709F819B800fa8B3726`](https://arbiscan.io/address/0xa9085918d5632EA12BA91709F819B800fa8B3726#code) | [`0xa80A1F63bb8d5cece044E4e12480dB3930E9885C`](https://arbiscan.io/address/0xa80A1F63bb8d5cece044E4e12480dB3930E9885C#code) |

### Other Contract / Parameter Changes

- Set the Pump on each whitelisted Well to Multi Flow Pump v1.2.1 at [`0xBA150002660BbCA20675D1C1535Cd76C98A95b13`](https://arbiscan.io/address/0xBA150002660BbCA20675D1C1535Cd76C98A95b13#code).
- Set the applicable Well Functions to Constant Product 2 v1.2.1 at [`0xBA15000450Bf6d48ec50BD6327A9403E401b72b4`](https://arbiscan.io/address/0xBA15000450Bf6d48ec50BD6327A9403E401b72b4#code). BEAN:USDC and BEAN:USDT retained their previous Well Functions.

**Linked libraries**

| Library | Previous Implementation | New Implementation | Used By |
| --- | --- | --- | --- |
| `LibConvert` | [`0xB6acd16B4bF6839787883CE37a913ac1074349e2`](https://arbiscan.io/address/0xB6acd16B4bF6839787883CE37a913ac1074349e2#code) | [`0x86525498Ec15788410D42c77F960560eAcbFa8BB`](https://arbiscan.io/address/0x86525498Ec15788410D42c77F960560eAcbFa8BB#code) | `ConvertFacet` |
| `LibEvaluate` | [`0x67e6CCB95f0Bd4a221A1A32981417e4e3fbf176f`](https://arbiscan.io/address/0x67e6CCB95f0Bd4a221A1A32981417e4e3fbf176f#code) | [`0x1cD310F1146B7251155e70978dC08987537D6181`](https://arbiscan.io/address/0x1cD310F1146B7251155e70978dC08987537D6181#code) | `SeasonFacet` |
| `LibFlood` | [`0xa5fD2aaD3308A246bF219e8DA228EB86b8947A23`](https://arbiscan.io/address/0xa5fD2aaD3308A246bF219e8DA228EB86b8947A23#code) | [`0x2A6A6bBD632834A9190585474E1855f6423E0EF4`](https://arbiscan.io/address/0x2A6A6bBD632834A9190585474E1855f6423E0EF4#code) | `SeasonFacet` |
| `LibGauge` | [`0x02960251E6d2Ef0cCD79Ad1927065F55132aC717`](https://arbiscan.io/address/0x02960251E6d2Ef0cCD79Ad1927065F55132aC717#code) | [`0x2A02A8309259DB449A7c057fA39928054FB2F3A0`](https://arbiscan.io/address/0x2A02A8309259DB449A7c057fA39928054FB2F3A0#code) | `SeasonFacet` |
| `LibGerminate` | [`0x89c115109a3e91FCF9f31091AF7698F21681c0DF`](https://arbiscan.io/address/0x89c115109a3e91FCF9f31091AF7698F21681c0DF#code) | [`0x9B06BDDAb21efAC326856b64FA8338c3cEd83aD0`](https://arbiscan.io/address/0x9B06BDDAb21efAC326856b64FA8338c3cEd83aD0#code) | `SeasonFacet` |
| `LibIncentive` | [`0xE2f050E289dD79477a0d98DFffF90e4210E4caA7`](https://arbiscan.io/address/0xE2f050E289dD79477a0d98DFffF90e4210E4caA7#code) | [`0x16FB90Cc743bdA7c9eC6d5360Bb4a313D2B1e03D`](https://arbiscan.io/address/0x16FB90Cc743bdA7c9eC6d5360Bb4a313D2B1e03D#code) | `SeasonFacet` |
| `LibLockedUnderlying` | [`0x8968BF3c83Cb25830d34Ac3065453460AdB9002D`](https://arbiscan.io/address/0x8968BF3c83Cb25830d34Ac3065453460AdB9002D#code) | [`0x960A34B731038e17aE19Af3ABC244faFe7daD52E`](https://arbiscan.io/address/0x960A34B731038e17aE19Af3ABC244faFe7daD52E#code) | `SeasonGettersFacet` |
| `LibPipelineConvert` | [`0x08ACB7258a3DBCa0f040BD2c5f07E97b247fA030`](https://arbiscan.io/address/0x08ACB7258a3DBCa0f040BD2c5f07E97b247fA030#code) | [`0xF8510300189B2E8c636FFF3e9aD02E62EE9727D7`](https://arbiscan.io/address/0xF8510300189B2E8c636FFF3e9aD02E62EE9727D7#code) | `ConvertFacet`, `PipelineConvertFacet` |
| `LibShipping` | [`0xE20d32dB7Dd34D86b0704EB32841920Fc40970B8`](https://arbiscan.io/address/0xE20d32dB7Dd34D86b0704EB32841920Fc40970B8#code) | [`0x007BcddCa929BBEcF8347F68A0Bc6CBe3c827102`](https://arbiscan.io/address/0x007BcddCa929BBEcF8347F68A0Bc6CBe3c827102#code) | `SeasonFacet` |
| `LibSilo` | [`0xdDe5EF030cC400EF2Ea7c37f0819b59217F6bb34`](https://arbiscan.io/address/0xdDe5EF030cC400EF2Ea7c37f0819b59217F6bb34#code) | [`0x6a9B79Dda38515B3f77c3eF5bF6CFeE030cf91a8`](https://arbiscan.io/address/0x6a9B79Dda38515B3f77c3eF5bF6CFeE030cf91a8#code) | `ConvertFacet`, `PipelineConvertFacet` |
| `LibTokenSilo` | [`0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981`](https://arbiscan.io/address/0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981#code) | [`0xe901471329A7F3FC4BB8DB10dF285F602BaE2A18`](https://arbiscan.io/address/0xe901471329A7F3FC4BB8DB10dF285F602BaE2A18#code) | `ConvertFacet`, `PipelineConvertFacet` |
| `LibWellMinting` | [`0x2487387F67c2FF45C4222A1CfB56BE8b34571ABD`](https://arbiscan.io/address/0x2487387F67c2FF45C4222A1CfB56BE8b34571ABD#code) | [`0xA2c2Ba13a982E0eA189dE687e820a22205971E82`](https://arbiscan.io/address/0xA2c2Ba13a982E0eA189dE687e820a22205971E82#code) | `SeasonFacet`, `SeasonGettersFacet` |

### Function Changes

- Updated the auction and Convert capacity accounting to use the Arbitrum block number. Updated the relevant capacity getters, including `getOverallConvertCapacity` and `getWellConvertCapacity`, and added `l2BlockNumber` and `getUsedConvertCapacity`.
- Corrected `getAmountOut` for a Convert from Unripe LP to Unripe Bean.
- Removed the low-Bean condition that stopped updates to Gauge Points and Seeds across Wells.
- Updated the Well configuration to use the new Pump and, where applicable, the new Constant Product 2 implementation. The latter updated the arithmetic in `calcRate`.
- The `SeasonFacet` cut also repointed `getShipmentRoutes`, a read function, and `setShipmentRoutes`, a write function. [Historical implementation](https://github.com/BeanstalkFarms/Beanstalk/blob/a26664dd64ca39bdc1db98355736363f29a9fc06/protocol/contracts/beanstalk/sun/SeasonFacet/Distribution.sol#L32-L45)

## Beans Minted

None as part of the upgrade.
