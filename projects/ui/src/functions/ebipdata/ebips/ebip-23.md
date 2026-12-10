Executed on August 24, 2026 at 03:23 UTC on Arbitrum One. The subsequent liquidity withdrawal executed at 03:51 UTC.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

1. **Protected backing.** Remove 90% of the liquidity in the BEAN:wstETH [Well](https://docs.basin.exchange/) at execution and hold the proceeds in a dedicated 2-of-3 multisig. Continue counting that position as backing for [Unripe LP](https://docs.bean.money/almanac/protocol/glossary#unripe-assets).
2. **Requests for fill.** Give traders the option to request a fill based on the combined reserves of the Well and the multisig at the time of the fill.
3. **LP replenishment.** Replenish Beanstalk’s locally held Well LP when it falls below 5% of the pre-withdrawal balance.
4. **Enroot validation.** Validate [Enroot](https://docs.bean.money/almanac/protocol/glossary#enroot) inputs before updating [Silo](https://docs.bean.money/almanac/protocol/glossary#silo) accounting.

## Links

- [Original EBIP-23](https://github.com/BeanstalkFarms/Beanstalk/issues/1189)
- [Diamond Cut and LP Transfer Transaction](https://arbitrum.blockscout.com/tx/0x8bed6bf888aa5e757809693d8c2c958cb05538bcaae813f7ac398326add15207)
- [Liquidity Withdrawal Transaction](https://arbitrum.blockscout.com/tx/0x5e605c9d6e1046e4da2dff6328ff139a57b3568a32aed894d53e4e3ad2982cba)
- [Request for Fill Multisig](https://app.safe.global/home?safe=arb1:0x2B25b6F1c75231E30e89EF670999E2A3B1029CcE)
- [Post-deployment source synchronization](https://github.com/BeanstalkFarms/Beanstalk/pull/1193)

## Problems

### 1. Protected backing

A large share of Beanstalk’s liquidity was concentrated in the BEAN:wstETH Well. The BCM was concerned that faster AI-assisted vulnerability discovery increased the risk of keeping that liquidity directly exposed to Beanstalk’s contracts.

### 2. Requests for fill

With less liquidity in the Well, a trader placing the same order directly in the Well could receive a worse price.

### 3. LP replenishment

Moving backing into external custody left Beanstalk with less LP available for immediate payouts. A withdrawal that requires more LP than Beanstalk holds locally depends on that LP being restored first.

### 4. Enroot validation

The batch Enroot path did not consistently validate the supplied [Deposits](https://docs.bean.money/almanac/protocol/glossary#deposit) before updating their accounting.

## Solutions

### 1. Protected backing

Transfer 130,004.1030895268 BEAN:wstETH Well LP from Beanstalk to the Request for Fill (RFF) Multisig, a 2-of-3 Safe controlled by a subset of BCM members. The multisig then redeems the LP in a separate transaction and holds the [Beans](https://docs.bean.money/almanac/protocol/glossary#bean) and wstETH. At the time, the BCM reported that the liquidity removed represented 89.3807% of the protocol’s total liquidity. The accounting continues to include both locally held and protected backing when calculating the total backing for Unripe LP.

### 2. Requests for fill

Traders can trade directly in the Well for immediate execution or submit a private RFF through the Beanstalk interface. A trader requesting a fill approves the RFF Multisig to transfer the input Beans or wstETH. The policy orders requests by submission time and prices them at the time of fill. It calls for fills at irregular intervals within one month of submission and lets the multisig skip de minimis requests.

The fill calculation uses constant-product pricing with the combined reserves at fill time. For each token, add the amount in the Well and the amount held by the RFF Multisig. For an input quantity $x$, the output is $xR_{\mathrm{out}}/(R_{\mathrm{in}}+x)$, where $R_{\mathrm{in}}$ and $R_{\mathrm{out}}$ are the combined reserves of the input and output tokens, respectively.

### 3. LP replenishment

When the LP Beanstalk holds falls below 5% of the pre-withdrawal balance, the RFF Multisig’s policy is to add liquidity back to the Well and restore the resulting LP to Beanstalk. The threshold is half the 10% left in Beanstalk immediately after the withdrawal. Until sufficient LP is restored, payouts remain limited by locally available backing. The BCM may use any surplus realized on replenishment for the protocol.

### 4. Enroot validation

Require batch Enroot requests to reference distinct, existing Deposits with positive balances and positive quantities. Reject requests that reference stems above the current stem tip or supply mismatched lists of stems and quantities.

## Rationale

### 1. Protected backing

Holding the underlying tokens outside Beanstalk and the Well reduces the exposure of that capital to those contracts. Keeping the position in the backing calculation preserves the accounting for Unripe LP holders. The BCM executed before announcing the change to avoid drawing attention to the liquidity while it was still exposed.

### 2. Requests for fill

The two routes let traders choose between an immediate Well trade and a later fill that takes the removed liquidity into account. Pricing at the time of fill reflects reserves when the trade occurs.

### 3. LP replenishment

A local LP buffer lets Beanstalk satisfy requests it can fund directly. The threshold gives the multisig a rule for restoring that buffer. Replenishment depends on the available reserves and the multisig executing the transaction.

### 4. Enroot validation

Validating the batch before applying it protects Deposit accounting from invalid or repeated entries.

## Contract Changes

### Initialization

The Diamond cut called `InitProtectedUnderlying.init(address,uint256)` at [`0x2348528B57c67405645b10adA0e04aa19BDc7C35`](https://arbiscan.io/address/0x2348528B57c67405645b10adA0e04aa19BDc7C35#code). The initializer designated the RFF Multisig as custodian. It reclassified 130,004.1030895268 BEAN:wstETH Well LP from `balanceOfUnderlying` to `protectedUnderlying` and transferred that LP to the custodian in the same transaction. The Safe later redeemed the LP for Beans and wstETH. [Initializer source](https://github.com/BeanstalkFarms/Beanstalk/blob/979849d76199abf8e0252b050bb3f03106d00b53/protocol/contracts/beanstalk/init/InitProtectedUnderlying.sol)

### Facet Changes

| Facet | Action | Previous Implementation | New Implementation |
| --- | --- | --- | --- |
| `UnripeFacet` | Add protected-backing functions and replace existing selectors | [`0x87f1fb2cf1cdc19103739f7cdb0068b203184354`](https://arbiscan.io/address/0x87f1fb2cf1cdc19103739f7cdb0068b203184354#code) | [`0x5bb6010969Dc3e33dc367Ab06381Ac0Cd56f9f6E`](https://arbiscan.io/address/0x5bb6010969Dc3e33dc367Ab06381Ac0Cd56f9f6E#code) |
| `BDVFacet` | Replace affected selectors | [`0x4da6aaed2a2c3605f7c098037014003697cb0426`](https://arbiscan.io/address/0x4da6aaed2a2c3605f7c098037014003697cb0426#code) | [`0x21421BAFa23A99528ec37bED04f20107e4975da2`](https://arbiscan.io/address/0x21421BAFa23A99528ec37bED04f20107e4975da2#code) |
| `ConvertFacet` | Replace affected selectors | [`0xce333cc99c477a7d96fde73905e0b3576e86b321`](https://arbiscan.io/address/0xce333cc99c477a7d96fde73905e0b3576e86b321#code) | [`0x2D68EBF49aF422FE109Aa74cac2b1D884Cb17973`](https://arbiscan.io/address/0x2D68EBF49aF422FE109Aa74cac2b1D884Cb17973#code) |
| `SeasonFacet` | Replace affected selectors | [`0x64504c8b23350feeebd5bb978633c0cfffb9d536`](https://arbiscan.io/address/0x64504c8b23350feeebd5bb978633c0cfffb9d536#code) | [`0xa0be645f47A7a457bCe1c07a7972Cb87B0546251`](https://arbiscan.io/address/0xa0be645f47A7a457bCe1c07a7972Cb87B0546251#code) |
| `SeasonGettersFacet` | Replace affected selectors | [`0xdb9882aaac47fc1d62942951311704fddf531ebd`](https://arbiscan.io/address/0xdb9882aaac47fc1d62942951311704fddf531ebd#code) | [`0x679610b4e31D09310957aB993BA0Fa8Dbc44A134`](https://arbiscan.io/address/0x679610b4e31D09310957aB993BA0Fa8Dbc44A134#code) |
| `GaugeGettersFacet` | Replace affected selectors | [`0x2e804f24134bacf12036757d1dcdccbbbb3e2f31`](https://arbiscan.io/address/0x2e804f24134bacf12036757d1dcdccbbbb3e2f31#code) | [`0xD7c4440C7A76373934e25E01FB85E23C1Fd92C52`](https://arbiscan.io/address/0xD7c4440C7A76373934e25E01FB85E23C1Fd92C52#code) |
| `EnrootFacet` | Replace affected selectors | [`0x3af703faca14a0201e5aa98d91ca1dbb10a8f110`](https://arbiscan.io/address/0x3af703faca14a0201e5aa98d91ca1dbb10a8f110#code) | [`0x638BcADAC2B64356e0EA8632629028302423a5e4`](https://arbiscan.io/address/0x638BcADAC2B64356e0EA8632629028302423a5e4#code) |
| `FertilizerFacet` | Remove `beginBarnRaiseMigration(address)` (`0xe3d4e44c`) | [`0x7b2bda06ce2cd8287e169b241d68d1bb6568e342`](https://arbiscan.io/address/0x7b2bda06ce2cd8287e169b241d68d1bb6568e342#code) | No replacement for the removed selector |

### Other Contract / Parameter Changes

Appended `protectedUnderlying` and `protectedUnderlyingCustodian` to `UnripeSettings`. RFF pricing, ordering, and execution cadence describe the multisig’s operating policy. They are outside the Diamond cut.

**Linked libraries**

| Library | Previous Implementation | New Implementation | Used By |
| --- | --- | --- | --- |
| `LibConvert` | [`0x86525498Ec15788410D42c77F960560eAcbFa8BB`](https://arbiscan.io/address/0x86525498Ec15788410D42c77F960560eAcbFa8BB#code) | [`0x68e867f7cac065428cB5Fec7AcBeB14d38982C0a`](https://arbiscan.io/address/0x68e867f7cac065428cB5Fec7AcBeB14d38982C0a#code) | `ConvertFacet` |
| `LibEvaluate` | [`0x1cD310F1146B7251155e70978dC08987537D6181`](https://arbiscan.io/address/0x1cD310F1146B7251155e70978dC08987537D6181#code) | [`0x85682dAc79F042F2Fb009524B3F6C8a30021e274`](https://arbiscan.io/address/0x85682dAc79F042F2Fb009524B3F6C8a30021e274#code) | `SeasonFacet` |
| `LibFlood` | [`0x2A6A6bBD632834A9190585474E1855f6423E0EF4`](https://arbiscan.io/address/0x2A6A6bBD632834A9190585474E1855f6423E0EF4#code) | [`0xc898a7f39F0F5123A4177866A09171a4598F5931`](https://arbiscan.io/address/0xc898a7f39F0F5123A4177866A09171a4598F5931#code) | `SeasonFacet` |
| `LibGauge` | [`0x2A02A8309259DB449A7c057fA39928054FB2F3A0`](https://arbiscan.io/address/0x2A02A8309259DB449A7c057fA39928054FB2F3A0#code) | [`0x43b2B4595B2d93ACd411Ce025250F7507fD7cafC`](https://arbiscan.io/address/0x43b2B4595B2d93ACd411Ce025250F7507fD7cafC#code) | `SeasonFacet` |
| `LibGerminate` | [`0x9B06BDDAb21efAC326856b64FA8338c3cEd83aD0`](https://arbiscan.io/address/0x9B06BDDAb21efAC326856b64FA8338c3cEd83aD0#code) | [`0x44e942d12b13f5aFcDa55fd9446D84EE9c6dBD09`](https://arbiscan.io/address/0x44e942d12b13f5aFcDa55fd9446D84EE9c6dBD09#code) | `SeasonFacet` |
| `LibIncentive` | [`0x16FB90Cc743bdA7c9eC6d5360Bb4a313D2B1e03D`](https://arbiscan.io/address/0x16FB90Cc743bdA7c9eC6d5360Bb4a313D2B1e03D#code) | [`0xF5e2807B77299b5ADbe58c92d44951c8C86ffE69`](https://arbiscan.io/address/0xF5e2807B77299b5ADbe58c92d44951c8C86ffE69#code) | `SeasonFacet` |
| `LibLockedUnderlying` | [`0x8968BF3c83Cb25830d34Ac3065453460AdB9002D`](https://arbiscan.io/address/0x8968BF3c83Cb25830d34Ac3065453460AdB9002D#code) (`UnripeFacet`, `GaugeGettersFacet`), [`0x960A34B731038e17aE19Af3ABC244faFe7daD52E`](https://arbiscan.io/address/0x960A34B731038e17aE19Af3ABC244faFe7daD52E#code) (`SeasonGettersFacet`, `LibEvaluate`) | [`0xff1dd6d338810D88da81BAF8088677FeF470a0dc`](https://arbiscan.io/address/0xff1dd6d338810D88da81BAF8088677FeF470a0dc#code) | `UnripeFacet`, `SeasonGettersFacet`, `GaugeGettersFacet`, `LibEvaluate` |
| `LibPipelineConvert` | [`0xF8510300189B2E8c636FFF3e9aD02E62EE9727D7`](https://arbiscan.io/address/0xF8510300189B2E8c636FFF3e9aD02E62EE9727D7#code) | [`0xbD088Ab7eFCa3e6a9591073dAA2A28A5c15726A4`](https://arbiscan.io/address/0xbD088Ab7eFCa3e6a9591073dAA2A28A5c15726A4#code) | `ConvertFacet` |
| `LibShipping` | [`0x007BcddCa929BBEcF8347F68A0Bc6CBe3c827102`](https://arbiscan.io/address/0x007BcddCa929BBEcF8347F68A0Bc6CBe3c827102#code) | [`0x7497b45559e659dedC0C6c6F842029e30E551E55`](https://arbiscan.io/address/0x7497b45559e659dedC0C6c6F842029e30E551E55#code) | `SeasonFacet` |
| `LibSilo` | [`0x6a9B79Dda38515B3f77c3eF5bF6CFeE030cf91a8`](https://arbiscan.io/address/0x6a9B79Dda38515B3f77c3eF5bF6CFeE030cf91a8#code) (`ConvertFacet`), [`0xdDe5EF030cC400EF2Ea7c37f0819b59217F6bb34`](https://arbiscan.io/address/0xdDe5EF030cC400EF2Ea7c37f0819b59217F6bb34#code) (`EnrootFacet`) | [`0x7D668415E36e005820b587e77B1D2e99845C136e`](https://arbiscan.io/address/0x7D668415E36e005820b587e77B1D2e99845C136e#code) | `ConvertFacet`, `EnrootFacet` |
| `LibTokenSilo` | [`0xe901471329A7F3FC4BB8DB10dF285F602BaE2A18`](https://arbiscan.io/address/0xe901471329A7F3FC4BB8DB10dF285F602BaE2A18#code) (`ConvertFacet`), [`0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981`](https://arbiscan.io/address/0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981#code) (`EnrootFacet`) | [`0xdC66303c59A587bbEb08672949FB55612Df7200a`](https://arbiscan.io/address/0xdC66303c59A587bbEb08672949FB55612Df7200a#code) | `ConvertFacet`, `EnrootFacet` |
| `LibWellMinting` | [`0xA2c2Ba13a982E0eA189dE687e820a22205971E82`](https://arbiscan.io/address/0xA2c2Ba13a982E0eA189dE687e820a22205971E82#code) | [`0xDE04eeDf66916D9bAe5204A615C9243c5BD49bD7`](https://arbiscan.io/address/0xDE04eeDf66916D9bAe5204A615C9243c5BD49bD7#code) | `SeasonFacet`, `SeasonGettersFacet` |

### Function Changes

- Updated Unripe backing calculations to include local and protected backing. Updated dependent locked-liquidity, [Bean Denominated Value](https://docs.bean.money/almanac/protocol/glossary#bean-denominated-value), [Convert](https://docs.bean.money/almanac/protocol/glossary#convert), [Season](https://docs.bean.money/almanac/protocol/glossary#season), and [Seed Gauge](https://docs.bean.money/almanac/protocol/glossary#seed-gauge-system) calculations accordingly. Payouts continue to require sufficient underlying in Beanstalk custody.
- Added `getProtectedUnderlying` and `getProtectedUnderlyingCustodian`. Added `restoreProtectedUnderlying(uint256)` so the designated custodian can return LP and restore the corresponding local backing.
- Hardened `enrootDeposits` input validation and rejected invalid zero-quantity, positive-BDV Deposit writes.

### Event Changes

- Added `ProtectUnderlying(address indexed recipient, uint256 underlying)` to record backing moved into protected custody.
- Added `RestoreProtectedUnderlying(address indexed account, uint256 underlying)` to record backing restored to Beanstalk.

## Beans Minted

None as part of the upgrade.
