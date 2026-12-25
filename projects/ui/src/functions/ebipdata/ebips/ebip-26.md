Executed on December 24, 2026 at 14:26:20, 16:16:17 and 16:16:56 UTC on Arbitrum One.

**Submitter** · [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

1. **[Unripe](https://docs.bean.money/almanac/protocol/glossary#unripe-assets) [Well](https://docs.basin.exchange/components/well) [Converts](https://docs.bean.money/almanac/protocol/glossary#convert):** Reopen Converts between Unripe Beans and Unripe LP. Require the underlying trade to return at least 99% of its value at each of three reference prices.
2. **Convert Capacity:** Count each Convert once and carry its use of capacity across blocks. Let [Farmers](https://docs.bean.money/almanac/protocol/glossary#farmers) limit [Grown Stalk](https://docs.bean.money/almanac/protocol/glossary#grown-stalk) loss on a [Pipeline](https://docs.bean.money/almanac/protocol/glossary#pipeline) Convert.
3. **Value Retained in the [Silo](https://docs.bean.money/almanac/protocol/glossary#silo):** Limit the [Bean Denominated Value (BDV)](https://docs.bean.money/almanac/protocol/glossary#bean-denominated-value) and [Flood](https://docs.bean.money/almanac/protocol/glossary#flood) eligibility that a converted [Deposit](https://docs.bean.money/almanac/protocol/glossary#deposit) can carry forward.
4. **[Planting](https://docs.bean.money/almanac/protocol/glossary#plant), [Enrooting](https://docs.bean.money/almanac/protocol/glossary#enroot) and [Germination](https://docs.bean.money/almanac/protocol/glossary#germination):** Keep Planted [Earned Beans](https://docs.bean.money/almanac/protocol/glossary#earned-beans) active, protect [Revitalized Stalk](https://docs.bean.money/almanac/protocol/glossary#revitalized-stalk) and preserve the Germination schedule when token settings change.
5. **Deposit Transfers and [Withdrawals](https://docs.bean.money/almanac/protocol/glossary#withdraw):** Honor operator approvals, reject invalid Deposit transfers and allow partial Withdrawals from Deposits with zero BDV.
6. **Well Oracles:** Correct reserve calculations in the BEAN:USDC, BEAN:USDT and BEAN:WBTC Wells and update how [Sunrise](https://docs.bean.money/almanac/protocol/glossary#gm) reads prices.
7. **[Seed](https://docs.bean.money/almanac/protocol/glossary#seeds) Gauge and Sunrise:** Require 1,000 non-Germinating BDV for an LP token to set the maximum [Gauge Points](https://docs.bean.money/almanac/protocol/glossary#gauge-points) per BDV. Keep Sunrise running when a required ratio is undefined.
8. **Floods and [Plenty](https://docs.bean.money/almanac/peg-maintenance/flood):** Limit the [Beans](https://docs.bean.money/almanac/protocol/glossary#bean) sold in each Flood and preserve claims to Plenty after a Well leaves the whitelist.
9. **[Fertilizer](https://docs.bean.money/almanac/protocol/glossary#fertilizer) Purchases:** Tie Fertilizer issuance to the liquidity [Beanstalk](https://docs.bean.money/almanac/protocol/glossary#beanstalk) receives in the [Barn Raise](https://docs.bean.money/almanac/protocol/glossary#barn-raise).
10. **[Soil](https://docs.bean.money/almanac/protocol/glossary#soil) and [Sowing](https://docs.bean.money/almanac/protocol/glossary#sow):** Apply the correct [Pod Rate](https://docs.bean.money/almanac/protocol/glossary#pod-rate) adjustment to Soil above peg and report the Beans actually Sown.
11. **[Pod Market](https://docs.bean.money/almanac/protocol/glossary#pod-market):** Prevent [Pod Orders](https://docs.bean.money/almanac/protocol/glossary#pod-order) and [Pod Listings](https://docs.bean.money/almanac/protocol/glossary#pod-listing) from leaving remainders too small to fill.
12. **[Farm](https://docs.bean.money/almanac/protocol/glossary#farm) Calls and [Tractor](https://docs.bean.money/almanac/protocol/glossary#tractor):** Protect unused Ether during Farm calls and reject exhausted Tractor orders.

## Links

- [BCM transaction, nonce 16](https://arbiscan.io/tx/0x95cc6099d4d2c37d3a386be611a024185238b4a725056dbcce5b1e227c8e7180) · 14:26:20 UTC · Arbitrum block 536,309,028 · calls 1–6
- [BCM transaction, nonce 17](https://arbiscan.io/tx/0x2282c26bffc1c7334136748a99ebe6abb8f7c0bb09d4c926f167eb6f181f8c12) · 16:16:17 UTC · Arbitrum block 536,334,327 · call 7
- [BCM transaction, nonce 18](https://arbiscan.io/tx/0x90cb400a015b21b93a4c646facf36d1af5b70578c0542440d9579dabc9ee7825) · 16:16:56 UTC · Arbitrum block 536,334,479 · calls 8–10
- [Beanstalk Implementation PR #1209](https://github.com/BeanstalkFarms/Beanstalk/pull/1209) · [Implementation Commit b00050bf5d344c3da2440119aa0a225547704075](https://github.com/BeanstalkFarms/Beanstalk/commit/b00050bf5d344c3da2440119aa0a225547704075)
- [Basin Implementation PR #151](https://github.com/BeanstalkFarms/Basin/pull/151) · [Implementation Commit fc4b586d5fe19e0c55629fe820b88ec1187ad2ff](https://github.com/BeanstalkFarms/Basin/commit/fc4b586d5fe19e0c55629fe820b88ec1187ad2ff)
- [BCM Emergency Response Procedures](https://docs.bean.money/almanac/governance/beanstalk/bcm-process#emergency-response-procedures)

## Background

On November 29, 2026, [EBIP-25](https://github.com/BeanstalkFarms/Beanstalk-Governance-Proposals/blob/93707c2692d7b19e13b5ba5b9ca4a139697aae84/bip/ebip/ebip-25-temporarily-pause-unripe-well-converts.md) paused both Unripe Well Converts to protect their backing. [Chop](https://docs.bean.money/almanac/protocol/glossary#chop), direct Unripe-to-[Ripe](https://docs.bean.money/almanac/protocol/glossary#ripe-assets) Converts and Ripe Well Converts remained available. This EBIP replaces the pause with checks on each trade.

A Well’s [ΔB](https://docs.bean.money/almanac/protocol/glossary#deltab) measures how many Beans must be added to or removed from it to return to peg. The [Pump](https://docs.basin.exchange/components/pump) limits how quickly reported reserves can change. Beanstalk uses those capped reserves to measure Convert Capacity.

## Problems

### 1. Unripe Well Converts

Before the pause, the two routes used different recapitalization measures to calculate how many Unripe tokens to issue. A Convert could give the recipient a claim on more backing than the trade added. An unfavorable trade could also leave too much of the backing in the Well.

### 2. Convert Capacity

The protocol could count earlier Converts repeatedly inside one block, then forget their entire effect in the next block. A Farmer’s penalty could depend on how other Farmers split their transactions. Additional assets supplied through Pipeline could dilute the penalty.

### 3. Value Retained in the Silo

An adverse price change just before a direct Convert could reduce the value left in the Silo without reducing the rewards carried forward. In the other direction, extra value supplied during a Convert could acquire an existing Deposit’s age. A Convert during Rain could also erase eligibility for a Flood on value that stayed Deposited.

### 4. Planting, Enrooting and Germination

Planting placed Earned Beans at a Stem treated as Germinating even though their [Stalk](https://docs.bean.money/almanac/protocol/glossary#stalk) was active. Enrooting a Germinating Deposit credited its BDV increase to active Deposits, which could prevent a Withdrawal until Germination ended. A third party could also increase an Unripe Deposit’s recorded BDV without crediting the owner for growth on that increase.

Removing a token from the whitelist could strand Germinating Deposits. More than one Seed adjustment in the same [Season](https://docs.bean.money/almanac/protocol/glossary#season) could overwrite the rate used to determine which Deposits had matured.

### 5. Deposit Transfers and Withdrawals

An operator approved for all Deposits could still be unable to transfer them. A zero-token transfer could affect Roots, and a Farmer could be unable to Withdraw part of a Deposit whose recorded BDV rounded to zero.

### 6. Well Oracles

In Season 44,131, a failed calculation for BEAN:USDC produced an invalid reserve reading and distorted time-weighted ΔB. Other failures could prevent Stable2 from calculating reserves or leave the reported average for a quiet Well out of step with its stored reserves. A change in a Chainlink feed’s underlying aggregator could also interrupt price history.

### 7. Seed Gauge and Sunrise

A very small LP balance could dominate the Gauge Points per BDV calculation. Zero denominators in the Gauge or the locked Bean calculation could stop Sunrise. Some getters could suggest a change in Gauge Points when the Gauge would leave them unchanged.

### 8. Floods and Plenty

A trade at Sunrise could increase the number of Beans minted into a Well. A missing price or an empty set of eligible Wells could interrupt Sunrise. Roots that were still Germinating when Rain began could share in a Flood, while removing a Well could make previously earned Plenty difficult to claim.

### 9. Fertilizer Purchases

Buyers could receive one Fertilizer per dollar of wstETH paid even when Beanstalk received fewer LP tokens than that contribution would normally buy. The recorded recapitalization could therefore rise faster than the liquidity restored.

### 10. Soil and Sowing

The Soil calculation still grouped eight cases per Pod Rate after the number increased to nine. Some above-peg Seasons received the wrong adjustment. The Sow event could also report Soil used instead of Beans burned. A separate gap in the Sunrise reward calculation left callers unpaid at delays of 239 and 240 seconds.

### 11. Pod Market

After a partial fill, an Order could retain fewer Beans than the minimum fill required. A Listing could leave too few [Pods](https://docs.bean.money/almanac/protocol/glossary#pods) to sell. A very small Order fill could round its cost to zero Beans.

### 12. Farm Calls and Tractor

A nested call through the [Depot](https://docs.bean.money/almanac/protocol/glossary#depot) could use Ether reserved for the outer call. Pasting data into a later call could change its selected function. A publisher could also publish a requisition with no executions left.

## Solutions

### 1. Unripe Well Converts

Allow Farmers to Convert Unripe Beans to Unripe LP when the Barn Raise Well is above peg and Unripe LP to Unripe Beans when it is below peg. The direction must agree with the Pump’s capped reserves and the Convert must fit within available capacity. Burn the input tokens in proportion to the backing used and issue output tokens in proportion to the backing received. Round the number burned up and the number issued down.

Require the underlying trade to return at least 99% of its marginal value at **each** of three prices measured before execution. These use the Barn Raise Well’s current reserves, the Pump’s capped reserves and its moving-average reserves. Each reserve observation must include at least 1,000 Beans. If a required price is unavailable or the trade fails any check, the Convert reverts. There is no fixed waiting period after a trade.

### 2. Convert Capacity

Measure the movement toward peg for each Well and across Wells. Restore capacity gradually in each direction, accounting for progress toward peg already reflected in the Pump’s capped reserves. Records older than four hours no longer count. Offsetting movement between two Wells counts in the same second. Only the unmatched effect persists afterward.

Direct Well Converts, including the Unripe routes, revert if they would incur a capacity penalty. A Pipeline Convert can proceed with a loss of Grown Stalk on the affected portion. The default Pipeline route permits a 100% loss of Grown Stalk. Farmers can choose a smaller maximum loss. The transaction reverts if it would exceed that share.

### 3. Value Retained in the Silo

For a direct Ripe Bean-to-LP or LP-to-Bean Convert, compare marginal output at the Well immediately before the Convert with marginal output at the Pump’s capped reserves. If the shortfall exceeds 1%, deduct the full missing share from the input BDV and Grown Stalk carried forward. The Convert’s own price impact is excluded from this comparison.

For a direct Convert, allow up to 0.5% above the larger of the retained input’s recorded and current BDV to carry over. For a Pipeline Convert, use the recorded input BDV. Put excess value in a separate Germinating Deposit, subject to rounding. Preserve Rain Roots only for eligible value that carries over and remains active.

### 4. Planting, Enrooting and Germination

Plant Earned Beans at the most recent non-Germinating Stem and credit the Grown Stalk between that Stem and the Stem Tip. The Farmer can immediately transfer, Withdraw or Convert that Deposit, subject to the usual route limits.

Require an Unripe Deposit to finish Germination before its holder can Enroot it. Anyone may lower the BDV of a single eligible Deposit through an Anti λ → λ Convert. An Unripe Deposit keeps its original Stem and its Grown Stalk falls proportionally. Its holder retains the right to Enroot a later increase.

Complete Germination for Deposits of a removed token. Preserve the previous Season’s Seed rate through subsequent changes in the same Season.

### 5. Deposit Transfers and Withdrawals

Allow an approved operator to transfer Deposits for the owner. Reject empty batches, zero-token transfers and transfers to the zero address. Check that a receiving contract accepts a safe transfer. Let Farmers Withdraw part of a zero-BDV Deposit.

### 6. Well Oracles

Move BEAN:USDC, BEAN:USDT and BEAN:WBTC to the updated Multi Flow Pump. Upgrade the two stablecoin Wells to Stable2 v1.2.0. Attempt to synchronize each whitelisted Well before taking its Sunrise observation. If the Pump cannot calculate a valid capped update, keep the previous capped reserves.

For an average that reaches the first round of a new Chainlink aggregator, extend that first price back to the beginning of the requested interval. Apply the same treatment to the external wstETH and weETH oracle.

### 7. Seed Gauge and Sunrise

For each whitelisted LP token with less than 1,000 non-Germinating BDV, count its Deposited BDV and Gauge Points per BDV as zero. Its Gauge Points can still change and count toward the total. Skip the Gauge update if a required USD price is unavailable or no LP BDV qualifies. Keep existing Seed rates if the maximum LP Gauge Points per BDV is zero.

If calculated locked Beans reach or exceed the Bean supply, use the full supply for evaluation, flag the oracle failure and leave the Bean-to-maximum-LP Gauge Points per BDV ratio unchanged.

### 8. Floods and Plenty

Use the smallest allocation calculated for each Well from current reserves, the prior Season’s time-weighted ΔB and Pump-capped reserves. If a required USD price is unavailable, defer the Well sales while allowing the [Field](https://docs.bean.money/almanac/protocol/glossary#field) portion to proceed.

Determine each Farmer’s share from the Roots active when Rain began, including eligible Roots that matured before the Farmer had a chance to [Mow](https://docs.bean.money/almanac/protocol/glossary#mow). Preserve accrued Plenty from formerly whitelisted Wells and include it when the Farmer claims all Plenty.

### 9. Fertilizer Purchases

Cap the purchase at the USD value of the wstETH paid. The gross payment must fit within the remaining recapitalization target. Compare the LP tokens actually received with the liquidity the same contribution would buy at the lowest recent Bean price in wstETH. Use the Pump’s capped and moving-average reserves and the available averages from the last 12 Seasons.

Allow a 1% tolerance on the equivalent wstETH contribution. If the shortfall exceeds the tolerance, reduce Fertilizer issuance and credit the adjusted purchase toward recapitalization. A buyer can specify minimums for both Fertilizer and LP tokens. The transaction reverts if either minimum is missed. For example, if the LP received represents 89.1% of the wstETH paid at the reference price, a $1,000 purchase yields 900 Fertilizer.

### 10. Soil and Sowing

Apply the low and high Pod Rate coefficients to the correct groups of cases. Report the Beans burned when a Farmer Sows. Restore the Sunrise incentive calculation at delays of 239 and 240 seconds.

### 11. Pod Market

Reject an Order that cannot fund a minimum fill and reject a fill that pays zero Beans. Cancel an unfillable Order remainder and refund the buyer’s unused Beans to their [Internal Balance](https://docs.bean.money/almanac/protocol/asset-states#balances). Remove an unfillable Listing remainder and leave those Pods with the seller.

### 12. Farm Calls and Tractor

Reserve Ether for the original caller, including Ether returned while Pipeline is active. Restrict entry through the Depot during protected operations and keep pasted data outside the function selector. Reject a Tractor requisition once its permitted executions have been used.

## Rationale

### 1. Unripe Well Converts

Each Unripe token represents a share of its own backing. Proportional pricing protects that share for holders who stay. The current price check limits how much the Convert itself can move the price. The two Pump checks limit the effect of a price move immediately before it.

### 2. Convert Capacity

A new block alone does not change how many Beans it takes to return a Well to peg. The capacity limit should reflect how far earlier Converts have already moved it. A separate loss limit lets a Farmer protect rewards as well as token output.

### 3. Value Retained in the Silo

The age of a Deposit and its rights to Flood proceeds should follow the value that remains in the Silo. Separating new value gives it the same waiting period as any other new Deposit.

### 4. Planting, Enrooting and Germination

Planting recognizes rewards that have already accrued. Enrooting must give the holder credit for the time the underlying value has been Deposited. Neither a third party nor a change in token settings should rewrite that history.

### 5. Deposit Transfers and Withdrawals

Authority should match the approval the Farmer granted. Moving no tokens should move no ownership rights. Rounding a Deposit’s value to zero should not prevent the Farmer from recovering the underlying tokens.

### 6. Well Oracles

Keeping the last valid reserves prevents a failed calculation from distorting minting and Soil issuance. Extending the first valid price preserves continuity when a feed changes aggregators.

### 7. Seed Gauge and Sunrise

A small position should not set the Seed rate for the rest of the Silo. Preserving the affected setting allows the other work of Sunrise to proceed until the inputs support a new calculation.

### 8. Floods and Plenty

A trade made just before Sunrise should not increase the size of a Flood. Whether a Farmer earned proceeds depends on their position when Rain began, even if the Well’s status changes before the Farmer claims.

### 9. Fertilizer Purchases

The purpose of the Barn Raise is to restore liquidity. The recent price history reduces the influence of a temporary change in the Well, while the tolerance accommodates ordinary price movement and rounding.

### 10. Soil and Sowing

Soil should respond to Beanstalk’s debt level. Reporting the Beans burned lets Farmers reconcile each Sow with their balance. The incentive to call Sunrise should remain in place throughout the delay.

### 11. Pod Market

A buyer should recover Beans that cannot purchase another valid fill. A seller should retain control of Pods that no longer meet the Listing’s terms.

### 12. Farm Calls and Tractor

Combining operations should preserve the caller’s choice of functions and the refund owed to them. Operators should be able to distinguish a newly available order from one that can no longer run.

## Contract Changes

### Initialization

The [BCM Safe](https://arbiscan.io/address/0xDd5b31E73dB1c566Ca09e1F1f74Df34913DaaF69#code) made ten calls to the [Beanstalk Diamond](https://arbiscan.io/address/0xD1A0060ba708BC4BCD3DA6C37EFa8deDF015FB70#code). The call numbers below run consecutively across the three transactions.

| Call | Change | Initializer or method |
| --- | --- | --- |
| 1 | Restricted Enroot and Anti λ → λ Converts. | `diamondCut` without an initializer |
| 2 | Changed the Pumps on BEAN:USDC and BEAN:USDT, initialized their reserves and cleared their old oracle snapshots. | `InitStable2PumpRepoint.init(Bounds,Bounds)` at [`0xd1f605DdC5B1bA139bA4A57961b144012b6aC852`](https://arbiscan.io/address/0xd1f605DdC5B1bA139bA4A57961b144012b6aC852#code) |
| 3 | Changed how Earned Beans enter the Silo. | `diamondCut` without an initializer |
| 4 | Repointed wstETH and weETH to the new oracle, retaining the feed settings. | `farm` with two `updateOracleImplementationForToken` calls |
| 5 | Updated Sunrise. Checked that no whitelisted Stable2 Well still used the old Pump. | `InitSeasonCut.init()` at [`0x72D4d93D236EAa0aE96eFb63fb4B4AbB487a439d`](https://arbiscan.io/address/0x72D4d93D236EAa0aE96eFb63fb4B4AbB487a439d#code) |
| 6 | Reopened both Unripe Well Convert routes. | `diamondCut` without an initializer |
| 7 | Replaced 252 selectors and added the Pipeline Grown Stalk limit. | `diamondCut` without an initializer |
| 8 | Replaced Stable2 v1.1.0 with v1.2.0 on BEAN:USDC and BEAN:USDT. Retained the new Pumps. | `InitStable2Upgrade.init(address)` at [`0x695346eD9a03e44911Aea2F379AC036ce61a521d`](https://arbiscan.io/address/0x695346eD9a03e44911Aea2F379AC036ce61a521d#code) |
| 9 | Changed the BEAN:WBTC Pump and cleared its previous oracle snapshot. | `InitWbtcPumpRepoint.init(address,Bounds)` at [`0x25bC477D51928f2dC5bcEec4627E58C24b706438`](https://arbiscan.io/address/0x25bC477D51928f2dC5bcEec4627E58C24b706438#code) |
| 10 | Installed the final Convert, Gauge, Flood, Germination and Fertilizer changes. Stored a partial-Season average for the Barn Raise Well. | `InitFertilizerPrice.init(address,uint256[])` at [`0xB4874AB762033d2fF7745f6D5bB3f33dd70779f6`](https://arbiscan.io/address/0xB4874AB762033d2fF7745f6D5bB3f33dd70779f6#code) |

### Facet Changes

The nine Diamond cuts replaced 299 distinct selectors and added three across 20 facets. The table compares the state before call 1 with the state after call 10. The three Add rows identify new functions on facets that also replaced existing functions.

| Facet | Action | Previous Implementation | New Implementation |
| --- | --- | --- | --- |
| `ClaimFacet` | Replace | [`0x76eF6b03775A4cDE7666C96f3Ca21feb736afeBC`](https://arbiscan.io/address/0x76eF6b03775A4cDE7666C96f3Ca21feb736afeBC#code) | [`0xFA0A10212eF8fdC00Fb80d5fD70d6573e15F57f4`](https://arbiscan.io/address/0xFA0A10212eF8fdC00Fb80d5fD70d6573e15F57f4#code) |
| `ConvertFacet` | Replace | [`0x9B1AF331507AC9Afc26F5e177Da32C79cb964AFc`](https://arbiscan.io/address/0x9B1AF331507AC9Afc26F5e177Da32C79cb964AFc#code) | [`0x0455Fe32A89f5aF46E5EF5ddf390d41fd5be2A25`](https://arbiscan.io/address/0x0455Fe32A89f5aF46E5EF5ddf390d41fd5be2A25#code) |
| `ConvertGettersFacet` | Replace | [`0xbbFF270b1296605a28dA108EC833a4c5bF50a64f`](https://arbiscan.io/address/0xbbFF270b1296605a28dA108EC833a4c5bF50a64f#code), [`0x6eF9cC52Eb37e0dE9592960c0c894a1000ac7dDf`](https://arbiscan.io/address/0x6eF9cC52Eb37e0dE9592960c0c894a1000ac7dDf#code) | [`0xce9F1658513336eEc06671318a76fCF0a49b78c0`](https://arbiscan.io/address/0xce9F1658513336eEc06671318a76fCF0a49b78c0#code) |
| `DepotFacet` | Replace | [`0x107F33211935bb72B721675c7e95a2d4cC0c96cc`](https://arbiscan.io/address/0x107F33211935bb72B721675c7e95a2d4cC0c96cc#code) | [`0x8aA1CDf1eE2Dd46416621b263E7550dBe096F853`](https://arbiscan.io/address/0x8aA1CDf1eE2Dd46416621b263E7550dBe096F853#code) |
| `EnrootFacet` | Replace | [`0x638BcADAC2B64356e0EA8632629028302423a5e4`](https://arbiscan.io/address/0x638BcADAC2B64356e0EA8632629028302423a5e4#code) | [`0x16c7aAAAFcE126603D5d6443eD58aDDb59Ca39Bc`](https://arbiscan.io/address/0x16c7aAAAFcE126603D5d6443eD58aDDb59Ca39Bc#code) |
| `FarmFacet` | Replace | [`0x24103B8141F97D9D8794fE2EE0eD96F577EeC05F`](https://arbiscan.io/address/0x24103B8141F97D9D8794fE2EE0eD96F577EeC05F#code) | [`0xDAD8E3A545126E42a8aB3BF73d709334805088a5`](https://arbiscan.io/address/0xDAD8E3A545126E42a8aB3BF73d709334805088a5#code) |
| `FertilizerFacet` | Replace | [`0x7B2BDA06CE2cD8287e169b241d68d1Bb6568e342`](https://arbiscan.io/address/0x7B2BDA06CE2cD8287e169b241d68d1Bb6568e342#code) | [`0x75D72034Bf4Dc353F43Fbb161074226B71BE64B9`](https://arbiscan.io/address/0x75D72034Bf4Dc353F43Fbb161074226B71BE64B9#code) |
| `FieldFacet` | Replace | [`0xa80A1F63bb8d5cece044E4e12480dB3930E9885C`](https://arbiscan.io/address/0xa80A1F63bb8d5cece044E4e12480dB3930E9885C#code) | [`0x0d2392E99afC88EEe7dE2a0B1Dc80565554Ac5D5`](https://arbiscan.io/address/0x0d2392E99afC88EEe7dE2a0B1Dc80565554Ac5D5#code) |
| `GaugeGettersFacet` | Replace | [`0xD7c4440C7A76373934e25E01FB85E23C1Fd92C52`](https://arbiscan.io/address/0xD7c4440C7A76373934e25E01FB85E23C1Fd92C52#code) | [`0x9936623702394a4f7AcCF456F44C06B65545B376`](https://arbiscan.io/address/0x9936623702394a4f7AcCF456F44C06B65545B376#code) |
| `L1ReceiverFacet` | Replace | [`0xE53e217254672ab00fC7A7Ddd00f27091AF9AE29`](https://arbiscan.io/address/0xE53e217254672ab00fC7A7Ddd00f27091AF9AE29#code) | [`0xfD847a4E7b22e4ac640496Bc7Cee2DF7844d75e3`](https://arbiscan.io/address/0xfD847a4E7b22e4ac640496Bc7Cee2DF7844d75e3#code) |
| `MarketplaceFacet` | Replace | [`0xFb125Dc8F159191565c48a43D1B6DdB5F32dF815`](https://arbiscan.io/address/0xFb125Dc8F159191565c48a43D1B6DdB5F32dF815#code) | [`0x63FcCAdb88A03AC9C15D1D3C7092952548Cf44F2`](https://arbiscan.io/address/0x63FcCAdb88A03AC9C15D1D3C7092952548Cf44F2#code) |
| `OracleFacet` | Replace | [`0x48Fa359664820A12ad6Ae8769ccB4365053da580`](https://arbiscan.io/address/0x48Fa359664820A12ad6Ae8769ccB4365053da580#code) | [`0x2cEAdA2A51948edd325C791491A1f14FDC444d0C`](https://arbiscan.io/address/0x2cEAdA2A51948edd325C791491A1f14FDC444d0C#code) |
| `PipelineConvertFacet` | Replace | [`0xA047EAD9719dE8B030a10dd3d152518db7cf0099`](https://arbiscan.io/address/0xA047EAD9719dE8B030a10dd3d152518db7cf0099#code) | [`0x3D57BE023770349D9a79aA77D42890E604194c45`](https://arbiscan.io/address/0x3D57BE023770349D9a79aA77D42890E604194c45#code) |
| `SeasonFacet` | Replace | [`0xa0be645f47A7a457bCe1c07a7972Cb87B0546251`](https://arbiscan.io/address/0xa0be645f47A7a457bCe1c07a7972Cb87B0546251#code) | [`0x1d08809cDBD49ceC30Dd3f0B29941fA6A9cF7f63`](https://arbiscan.io/address/0x1d08809cDBD49ceC30Dd3f0B29941fA6A9cF7f63#code) |
| `SeasonGettersFacet` | Replace | [`0x679610b4e31D09310957aB993BA0Fa8Dbc44A134`](https://arbiscan.io/address/0x679610b4e31D09310957aB993BA0Fa8Dbc44A134#code) | [`0xAe19113b2580DA746d1Eb776930630f93CC3D55B`](https://arbiscan.io/address/0xAe19113b2580DA746d1Eb776930630f93CC3D55B#code) |
| `SiloFacet` | Replace | [`0x5678345D444918a38ad9dC7CA1b0C208E1927094`](https://arbiscan.io/address/0x5678345D444918a38ad9dC7CA1b0C208E1927094#code) | [`0xf2d6575b40D567F0776cE8635266F130b65C0cB5`](https://arbiscan.io/address/0xf2d6575b40D567F0776cE8635266F130b65C0cB5#code) |
| `SiloGettersFacet` | Replace | [`0xb4F9d59f787642F64c73346A747Bf1984A52D4Ea`](https://arbiscan.io/address/0xb4F9d59f787642F64c73346A747Bf1984A52D4Ea#code) | [`0x6b8b7d84820983003f056e42Fe169960b3B6a749`](https://arbiscan.io/address/0x6b8b7d84820983003f056e42Fe169960b3B6a749#code) |
| `TokenFacet` | Replace | [`0xf8B5Fa117f492608b8f16AAE84C69175ead6A38d`](https://arbiscan.io/address/0xf8B5Fa117f492608b8f16AAE84C69175ead6A38d#code) | [`0xBb31ef685f9831e13Aa2b7b6bb40C4205fdBB7b3`](https://arbiscan.io/address/0xBb31ef685f9831e13Aa2b7b6bb40C4205fdBB7b3#code) |
| `TractorFacet` | Replace | [`0xcb84F1a368f303798DB6d9cE7B4084Aaf316479b`](https://arbiscan.io/address/0xcb84F1a368f303798DB6d9cE7B4084Aaf316479b#code) | [`0x9910710E0d6a81169701B12a159B4b52c31e25Fb`](https://arbiscan.io/address/0x9910710E0d6a81169701B12a159B4b52c31e25Fb#code) |
| `WhitelistFacet` | Replace | [`0x7f855852a7191635c845c4183a6335ecb0B7aFAb`](https://arbiscan.io/address/0x7f855852a7191635c845c4183a6335ecb0B7aFAb#code) | [`0x38e98348b76D4957a5Fb70Bf56B9cEb467600bcb`](https://arbiscan.io/address/0x38e98348b76D4957a5Fb70Bf56B9cEb467600bcb#code) |
| `PipelineConvertFacet` (`0x2a77f825`) | Add | — | [`0x3D57BE023770349D9a79aA77D42890E604194c45`](https://arbiscan.io/address/0x3D57BE023770349D9a79aA77D42890E604194c45#code) |
| `ConvertGettersFacet` (`0x0539e068`) | Add | — | [`0xce9F1658513336eEc06671318a76fCF0a49b78c0`](https://arbiscan.io/address/0xce9F1658513336eEc06671318a76fCF0a49b78c0#code) |
| `FertilizerFacet` (`0x966d3485`) | Add | — | [`0x75D72034Bf4Dc353F43Fbb161074226B71BE64B9`](https://arbiscan.io/address/0x75D72034Bf4Dc353F43Fbb161074226B71BE64B9#code) |

#### Intermediate facet implementations

The following addresses served during the upgrade. Each was superseded by a later call in the same release.

| BCM nonce | Call | Facet | Intermediate implementation |
| --- | --- | --- | --- |
| 16 | 1 | `ConvertFacet` | [`0xC4e8780765666B45Bbd3d399DBd526f299183eD9`](https://arbiscan.io/address/0xC4e8780765666B45Bbd3d399DBd526f299183eD9#code) |
| 16 | 1 | `EnrootFacet` | [`0x103Db0cAb913069b9BeE8dBF5638e0988E8C29Fa`](https://arbiscan.io/address/0x103Db0cAb913069b9BeE8dBF5638e0988E8C29Fa#code) |
| 16 | 3 | `ClaimFacet` | [`0xbC26C0fA5Ca06F529aCE4E166BCdEaaaAF83f235`](https://arbiscan.io/address/0xbC26C0fA5Ca06F529aCE4E166BCdEaaaAF83f235#code) |
| 16 | 3 | `SiloFacet` | [`0x1ea767243Dc673D939da0351b58d7c0917682665`](https://arbiscan.io/address/0x1ea767243Dc673D939da0351b58d7c0917682665#code) |
| 16 | 5 | `GaugeGettersFacet` | [`0x23A9F4FCC0175EFFAd43a8771df4762230c580Ef`](https://arbiscan.io/address/0x23A9F4FCC0175EFFAd43a8771df4762230c580Ef#code) |
| 16 | 5 | `SeasonFacet` | [`0xc8BcB89B8a48813A9B0B7EA3B4C41ae4798D89E2`](https://arbiscan.io/address/0xc8BcB89B8a48813A9B0B7EA3B4C41ae4798D89E2#code) |
| 16 | 5 | `SeasonGettersFacet` | [`0x50a32fbd567A2b541FA6d4664B65845bf8545aa5`](https://arbiscan.io/address/0x50a32fbd567A2b541FA6d4664B65845bf8545aa5#code) |
| 16 | 6 | `ConvertFacet` | [`0xB85A887b88124034Df0267c1dB7Ae6331E592D2d`](https://arbiscan.io/address/0xB85A887b88124034Df0267c1dB7Ae6331E592D2d#code) |
| 16 | 6 | `ConvertGettersFacet` | [`0x723e35b40d3e93365FCA4cDbC4B5c257364E84F2`](https://arbiscan.io/address/0x723e35b40d3e93365FCA4cDbC4B5c257364E84F2#code) |
| 16 | 6 | `PipelineConvertFacet` | [`0x61B72b6e5444Fd948e09c2b7595d6db12D449643`](https://arbiscan.io/address/0x61B72b6e5444Fd948e09c2b7595d6db12D449643#code) |
| 17 | 7 | `ConvertFacet` | [`0x911A76643AF9E363c74bd258680428926465F9dA`](https://arbiscan.io/address/0x911A76643AF9E363c74bd258680428926465F9dA#code) |
| 17 | 7 | `ConvertGettersFacet` | [`0xF73410746D4f95f2FdE538F66410f3D7FF7205B9`](https://arbiscan.io/address/0xF73410746D4f95f2FdE538F66410f3D7FF7205B9#code) |
| 17 | 7 | `GaugeGettersFacet` | [`0x41bebf108a4f88Af198fA5FE9e4C77b9Ba710f72`](https://arbiscan.io/address/0x41bebf108a4f88Af198fA5FE9e4C77b9Ba710f72#code) |
| 17 | 7 | `PipelineConvertFacet` | [`0xF516ae90Ea1F3b07eDBB69F1ecB3Fe1D6029f194`](https://arbiscan.io/address/0xF516ae90Ea1F3b07eDBB69F1ecB3Fe1D6029f194#code) |
| 17 | 7 | `SeasonFacet` | [`0x9aeEdE396EbE034b05D231543C447A0DCb1cf663`](https://arbiscan.io/address/0x9aeEdE396EbE034b05D231543C447A0DCb1cf663#code) |
| 17 | 7 | `SeasonGettersFacet` | [`0x2DDD7B3e906E7Dc27858d064aeC6C759E8C814A5`](https://arbiscan.io/address/0x2DDD7B3e906E7Dc27858d064aeC6C759E8C814A5#code) |

### Other Contract / Parameter Changes

#### Wells and price feeds

The Well proxy addresses and LP balances stayed in place. BEAN:WETH, BEAN:wstETH and BEAN:weETH retained their existing Pumps.

| Contract | Previous Implementation | New Implementation |
| --- | --- | --- |
| `MultiFlowPump` for BEAN:USDC, BEAN:USDT and BEAN:WBTC | [`0xBA150002660BbCA20675D1C1535Cd76C98A95b13`](https://arbiscan.io/address/0xBA150002660BbCA20675D1C1535Cd76C98A95b13#code) | [`0x8F83F259a9F28F1e6253475b961D6aAA76CbC146`](https://arbiscan.io/address/0x8F83F259a9F28F1e6253475b961D6aAA76CbC146#code) |
| `Stable2` for BEAN:USDC and BEAN:USDT | [`0xba150052e11591D0648b17A0E608511874921CBC`](https://arbiscan.io/address/0xba150052e11591D0648b17A0E608511874921CBC#code) | [`0x9a87E68a7F761bFef20da3e4d8E16C6811E59976`](https://arbiscan.io/address/0x9a87E68a7F761bFef20da3e4d8E16C6811E59976#code) |
| `LSDChainlinkOracle` for wstETH and weETH | [`0xCCCCCC35b53c8a16404Ae414AFa31F30A5B35626`](https://arbiscan.io/address/0xCCCCCC35b53c8a16404Ae414AFa31F30A5B35626#code) | [`0xCcD632ccc894e1E7855b9763D2C3eF9A4230e015`](https://arbiscan.io/address/0xCcD632ccc894e1E7855b9763D2C3eF9A4230e015#code) |
| BEAN:USDC (Pump change) | [`0xEaDDD2848e962817FD565eA269a7fEDb0588b3F4`](https://arbiscan.io/address/0xEaDDD2848e962817FD565eA269a7fEDb0588b3F4#code) | [`0xF38B9bbCB05e808B960f7182dd2D1dd1f7B7B68a`](https://arbiscan.io/address/0xF38B9bbCB05e808B960f7182dd2D1dd1f7B7B68a#code) |
| BEAN:USDT (Pump change) | [`0xdE8317A2A31a1684e2E4bEcedEc17700718630D8`](https://arbiscan.io/address/0xdE8317A2A31a1684e2E4bEcedEc17700718630D8#code) | [`0xDCa965D091CC0838E27DfC35c6af1b373C0f8CEf`](https://arbiscan.io/address/0xDCa965D091CC0838E27DfC35c6af1b373C0f8CEf#code) |
| BEAN:USDC (Well Function change) | [`0xF38B9bbCB05e808B960f7182dd2D1dd1f7B7B68a`](https://arbiscan.io/address/0xF38B9bbCB05e808B960f7182dd2D1dd1f7B7B68a#code) | [`0xda27465b1E56E34f86777005aB29a3d1A946f6E2`](https://arbiscan.io/address/0xda27465b1E56E34f86777005aB29a3d1A946f6E2#code) |
| BEAN:USDT (Well Function change) | [`0xDCa965D091CC0838E27DfC35c6af1b373C0f8CEf`](https://arbiscan.io/address/0xDCa965D091CC0838E27DfC35c6af1b373C0f8CEf#code) | [`0xefea90E08455Bb4BcE3AE13eD1720fA56282f8D4`](https://arbiscan.io/address/0xefea90E08455Bb4BcE3AE13eD1720fA56282f8D4#code) |
| BEAN:WBTC (Pump change) | [`0xd4baA4197Aa17c7f27A2465073de33690d77Ec7E`](https://arbiscan.io/address/0xd4baA4197Aa17c7f27A2465073de33690d77Ec7E#code) | [`0x30056953761b4885b28086BD389C50575B2a379f`](https://arbiscan.io/address/0x30056953761b4885b28086BD389C50575B2a379f#code) |

#### Initial reserve and price bounds

The BCM signed the following inclusive bounds for initializing each Pump. These were execution checks. They impose no ongoing trading range. The WBTC rate check applies when both reserves are positive.

| Well | Beans per paired token | Bean reserve |
| --- | ---: | ---: |
| BEAN:USDC | 16.684689–24.025953 | 79,635.200000–124,430.000000 |
| BEAN:USDT | 16.494109–23.751518 | 0–999.999999 |
| BEAN:WBTC | 815,665.744002–1,174,558.671363 | 0–999.999999 |

#### Linked libraries

The table lists the previous and final deployments and the final direct callers. Multiple previous addresses identify different deployments used by different facets. A dash denotes a new dependency.

| Library | Previous Implementation | New Implementation | Used By |
| --- | --- | --- | --- |
| `LibConvert` | [`0xaB4EB1D2fF2C68730Fc99F7b6261eaACf2547e01`](https://arbiscan.io/address/0xaB4EB1D2fF2C68730Fc99F7b6261eaACf2547e01#code) | [`0xAd1ff53fCf395e3fE9AB1ea7145c030bf6EdF9ed`](https://arbiscan.io/address/0xAd1ff53fCf395e3fE9AB1ea7145c030bf6EdF9ed#code) | `ConvertFacet` |
| `LibConvertCapacity` | — | [`0x65d65524798AEAF7EfEdc1F8Caa895d07BdeF6B5`](https://arbiscan.io/address/0x65d65524798AEAF7EfEdc1F8Caa895d07BdeF6B5#code) | `ConvertGettersFacet`, `LibPipelineConvert` |
| `LibEvaluate` | [`0x85682dAc79F042F2Fb009524B3F6C8a30021e274`](https://arbiscan.io/address/0x85682dAc79F042F2Fb009524B3F6C8a30021e274#code) | [`0x88b4FDeB302346F4eE8Efe10E86d83ba6EA0a4e5`](https://arbiscan.io/address/0x88b4FDeB302346F4eE8Efe10E86d83ba6EA0a4e5#code) | `SeasonFacet` |
| `LibFertilizerPrice` | — | [`0x7E4D5E8bEdaD25083fD72979105cFaBA24019393`](https://arbiscan.io/address/0x7E4D5E8bEdaD25083fD72979105cFaBA24019393#code) | `FertilizerFacet` |
| `LibFlood` | [`0xc898a7f39F0F5123A4177866A09171a4598F5931`](https://arbiscan.io/address/0xc898a7f39F0F5123A4177866A09171a4598F5931#code) | [`0x953Ec41e9AED85d5F5E905650dD806a498cdf975`](https://arbiscan.io/address/0x953Ec41e9AED85d5F5E905650dD806a498cdf975#code) | `SeasonFacet` |
| `LibGauge` | [`0x43b2B4595B2d93ACd411Ce025250F7507fD7cafC`](https://arbiscan.io/address/0x43b2B4595B2d93ACd411Ce025250F7507fD7cafC#code) | [`0x83C76DC707a2C445018AF9f80631593b6E1f012a`](https://arbiscan.io/address/0x83C76DC707a2C445018AF9f80631593b6E1f012a#code) | `SeasonFacet` |
| `LibGerminate` | [`0x44e942d12b13f5aFcDa55fd9446D84EE9c6dBD09`](https://arbiscan.io/address/0x44e942d12b13f5aFcDa55fd9446D84EE9c6dBD09#code) | [`0x44e942d12b13f5aFcDa55fd9446D84EE9c6dBD09`](https://arbiscan.io/address/0x44e942d12b13f5aFcDa55fd9446D84EE9c6dBD09#code) (unchanged) | `SeasonFacet` |
| `LibIncentive` | [`0xF5e2807B77299b5ADbe58c92d44951c8C86ffE69`](https://arbiscan.io/address/0xF5e2807B77299b5ADbe58c92d44951c8C86ffE69#code) | [`0x232C4B087a6CceE5bD2955cbE8D34d31A9faDdeA`](https://arbiscan.io/address/0x232C4B087a6CceE5bD2955cbE8D34d31A9faDdeA#code) | `SeasonFacet` |
| `LibLockedUnderlying` | [`0xff1dd6d338810D88da81BAF8088677FeF470a0dc`](https://arbiscan.io/address/0xff1dd6d338810D88da81BAF8088677FeF470a0dc#code) | [`0xff1dd6d338810D88da81BAF8088677FeF470a0dc`](https://arbiscan.io/address/0xff1dd6d338810D88da81BAF8088677FeF470a0dc#code) (unchanged) | `GaugeGettersFacet`, `LibEvaluate`, `SeasonGettersFacet` |
| `LibPipelineConvert` | [`0xbD088Ab7eFCa3e6a9591073dAA2A28A5c15726A4`](https://arbiscan.io/address/0xbD088Ab7eFCa3e6a9591073dAA2A28A5c15726A4#code), [`0xF8510300189B2E8c636FFF3e9aD02E62EE9727D7`](https://arbiscan.io/address/0xF8510300189B2E8c636FFF3e9aD02E62EE9727D7#code) | [`0x10446032b4Ecf1CD8574c520029eF9DB14f4ed89`](https://arbiscan.io/address/0x10446032b4Ecf1CD8574c520029eF9DB14f4ed89#code) | `ConvertFacet`, `PipelineConvertFacet` |
| `LibShipping` | [`0x7497b45559e659dedC0C6c6F842029e30E551E55`](https://arbiscan.io/address/0x7497b45559e659dedC0C6c6F842029e30E551E55#code) | [`0x7497b45559e659dedC0C6c6F842029e30E551E55`](https://arbiscan.io/address/0x7497b45559e659dedC0C6c6F842029e30E551E55#code) (unchanged) | `SeasonFacet` |
| `LibSilo` | [`0xdDe5EF030cC400EF2Ea7c37f0819b59217F6bb34`](https://arbiscan.io/address/0xdDe5EF030cC400EF2Ea7c37f0819b59217F6bb34#code), [`0x7D668415E36e005820b587e77B1D2e99845C136e`](https://arbiscan.io/address/0x7D668415E36e005820b587e77B1D2e99845C136e#code) | [`0xa2EBaAd71167e3a9526056DBB3f218c104763030`](https://arbiscan.io/address/0xa2EBaAd71167e3a9526056DBB3f218c104763030#code) | `ClaimFacet`, `ConvertFacet`, `EnrootFacet`, `L1ReceiverFacet`, `PipelineConvertFacet`, `SiloFacet` |
| `LibSiloPermit` | [`0x620fF53Fb1ae879Af099C95dbc129F06226aE7a3`](https://arbiscan.io/address/0x620fF53Fb1ae879Af099C95dbc129F06226aE7a3#code) | [`0x2fBa3dD4bf1aC30C3B5Fb04934Bb3508a0F30959`](https://arbiscan.io/address/0x2fBa3dD4bf1aC30C3B5Fb04934Bb3508a0F30959#code) | `SiloFacet` |
| `LibTokenSilo` | [`0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981`](https://arbiscan.io/address/0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981#code), [`0xdC66303c59A587bbEb08672949FB55612Df7200a`](https://arbiscan.io/address/0xdC66303c59A587bbEb08672949FB55612Df7200a#code) | [`0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981`](https://arbiscan.io/address/0x6C5860E9Fc6B35cfe3C98A4f5Aa686C7cf9F7981#code) | `ClaimFacet`, `ConvertFacet`, `EnrootFacet`, `L1ReceiverFacet`, `PipelineConvertFacet`, `SiloFacet` |
| `LibWellMinting` | [`0xDE04eeDf66916D9bAe5204A615C9243c5BD49bD7`](https://arbiscan.io/address/0xDE04eeDf66916D9bAe5204A615C9243c5BD49bD7#code) | [`0x321b14c01b01a199C5AeA9D2eF2b46267C349d75`](https://arbiscan.io/address/0x321b14c01b01a199C5AeA9D2eF2b46267C349d75#code) | `SeasonFacet`, `SeasonGettersFacet` |

#### Intermediate library implementations

| Call | Library | Intermediate implementation |
| --- | --- | --- |
| 3 | `LibSilo` | [`0x383C3808F5C7DD2d0E2EA4C2adF7B7303Dd00b45`](https://arbiscan.io/address/0x383C3808F5C7DD2d0E2EA4C2adF7B7303Dd00b45#code) |
| 5 | `LibEvaluate` | [`0x5fb586BF904367c97836d1ba92B52e51b2d502dc`](https://arbiscan.io/address/0x5fb586BF904367c97836d1ba92B52e51b2d502dc#code) |
| 6 | `LibConvert` | [`0x2AE34cFE93d5f12e690a5625B7D4eFe12C83b567`](https://arbiscan.io/address/0x2AE34cFE93d5f12e690a5625B7D4eFe12C83b567#code) |
| 6 | `LibPipelineConvert` | [`0xD5B2c4Fd123190194185b3B8acB6341CB100C805`](https://arbiscan.io/address/0xD5B2c4Fd123190194185b3B8acB6341CB100C805#code) |
| 7 | `LibFlood` | [`0xd432B400edbf9bcFFE621822bd263e615E913DEC`](https://arbiscan.io/address/0xd432B400edbf9bcFFE621822bd263e615E913DEC#code) |
| 7 | `LibGauge` | [`0xd722a1aA056c3f41Eabed33e6Fab844775d4E95D`](https://arbiscan.io/address/0xd722a1aA056c3f41Eabed33e6Fab844775d4E95D#code) |
| 7 | `LibPipelineConvert` | [`0x2C2E44B3F9bf778aef7e1887d69849d8a26D97b0`](https://arbiscan.io/address/0x2C2E44B3F9bf778aef7e1887d69849d8a26D97b0#code) |
| 7 | `LibWellMinting` | [`0x27C28D01B0550dA858b8ba483b7bbBeF0a382CB0`](https://arbiscan.io/address/0x27C28D01B0550dA858b8ba483b7bbBeF0a382CB0#code) |

### Function Changes

- Updated `LibUnripeConvert` to use each token’s pro rata backing for both the burn and the mint. Updated `getMaxAmountIn` and `getAmountOut` for the reopened routes. The maximum-input search can report zero when a trade worth approximately one Bean fails the checks. That search threshold does not impose a one-Bean execution minimum.
- Updated `LibPipelineConvert` to check the direction of the Barn Raise Well’s capped ΔB and available capacity for both Unripe routes. The checks use the underlying assets traded. Updated `LibWellConvert` to credit only the Beans supplied by the Convert.
- Added `LibConvertCapacity` to track use by direction. The recorded price moves back at 0.0004156 natural-log units per second, less progress toward peg already reflected by the Pump. Records older than four hours are ignored. Updated `LibConvert` and `LibPipelineConvert` to account for LP supply changes, earlier Converts and the converted assets’ own impact.
- Updated `getOverallConvertCapacity` and `getWellConvertCapacity` to report available capacity. `getUsedConvertCapacity(uint256)` reports outstanding use and ignores its former block-number argument.
- Added `pipelineConvertWithStalkSlippage` (`0x2a77f825`). Zero permits no Grown Stalk loss and `10¹⁸` permits a 100% loss. The minimum retained Grown Stalk rounds up. `pipelineConvert` retains the unrestricted loss limit.
- Added `getMissingConvertOutput(address,bool)` (`0x0539e068`). It returns the fraction of input value lost to a prior adverse move, scaled by `10¹⁸`. It excludes capacity penalties. The resulting Deposit can still have a higher BDV if the current value of the output warrants it.
- Updated `_depositConvertOutput` and `_depositPipelineConvertOutput` to split out new value at the Stem Tip. A gain below both 0.001 BDV and 0.001% of the carryover limit is discarded as rounding. Direct `convert` returns total output. A split Pipeline Convert returns the portion at the reported Stem.
- Updated `plant` to Deposit at `germinatingStem − 1` and credit the corresponding growth. Removed the special handling of Planted Beans in transfers and Withdrawals.
- Updated `enrootDeposit` and `enrootDeposits` to exclude Germinating Deposits. Batch validation rejects duplicate Stems, Stems above the Stem Tip and zero quantities. Restricted the Anti λ → λ Convert to a strict decrease in BDV and scaled Grown Stalk on Unripe Deposits to preserve the Stem.
- Updated `LibGerminate` and `LibWhitelist` to finish Germination after removal from the whitelist and retain the prior Season’s growth rate through multiple changes.
- Updated `deposit` to return BDV, corrected partial Withdrawals at zero BDV and applied `setApprovalForAll` to Deposit transfers. Added transfer validation and ERC-1155 receiver checks.
- Updated `MultiFlowPump` to retain the previous capped observation when a valid reserve update cannot be calculated. Updated `Stable2` to round LP supply down and required token reserves up. The first observation on each new Pump starts a fresh minting oracle history.
- Updated the Sunrise oracle to attempt `sync` before reading each whitelisted Well’s Pump. Bounded Chainlink averaging at 300 rounds per feed. A required history beyond that bound returns an unavailable price. Corrected failed Uniswap price reads and normalized time-weighted USD liquidity getters to 18 decimals.
- Updated `LibGauge` to exclude LP balances below 1,000 BDV from the calculation of the maximum Gauge Points per BDV. Updated `getGaugePointsWithParams` to account for Deposits completing Germination and return the current points when no update occurs.
- Updated `LibEvaluate` to handle locked Beans at or above total supply. A zero implied Barn Raise LP supply contributes zero locked Beans from Unripe LP in the updated calculation. The standalone `UnripeFacet` was not replaced.
- Updated `LibFlood` to calculate three sets of per-Well allocations and take the minimum for each Well. Preserved prior Plenty through whitelist changes, included eligible former Wells in `claimAllPlenty` and increased the precision of Plenty per Root from `10³⁰` to `10³⁶`.
- Added `getFertilizerOut(uint256)` (`0x966d3485`), which returns both Fertilizer and LP output. Updated `mintFertilizer` to check the gross purchase against remaining recapitalization, enforce both user minimums and reject zero issuance. The adjusted issuance determines recapitalization credit and new Bean backing for Unripe Beans.
- Added `LibFertilizerPrice`. Let `D` be the gross whole-dollar value of the wstETH payment, `W` the wstETH paid and `R` the wstETH that would have produced the LP received at the reference reserves with the same Bean contribution. Issue `min(D, floor(100 × D × R ÷ (99 × W)))` Fertilizer. With zero prior LP supply, issue `D`. Failed price reads are omitted. With nonzero LP supply and no valid reference, the purchase reverts.
- Updated `setSoilAbovePeg` to apply the low Pod Rate coefficient to cases 0–8 and the high coefficient to cases 27–35 within each group of 36. Corrected `LibIncentive.fracExp` at delays of 239 and 240 seconds.
- Updated Pod Order creation and filling to enforce the minimum fill cost, with a floor of one millionth of a Bean. Updated partial fills to cancel unfillable remainders.
- Updated the Depot, Farm, token and Tractor paths to reserve the outer call’s Ether. Protected function selectors in `LibBytes` and rejected exhausted requisitions in `publishRequisition`. The standalone Pipeline contract and Fertilizer token proxy were unchanged.

### Event Changes

- A split Convert emits `AddDeposit` for each resulting Deposit. The Pipeline `Convert` event reports the full output token count.
- Emitted `Stable2WellPumpRepointed`, `UpdatedOracleImplementationForToken`, `WellFunctionChanged` and `WbtcWellPumpChanged` for the corresponding configuration changes.
- Updated `Sow` to report the Beans burned above peg.
- A partial fill that leaves an unfillable remainder emits `PodOrderCancelled` or `PodListingCancelled` as applicable.

## Verification

All three Arbitrum receipts recorded the BCM Safe’s `ExecutionSuccess` event. The nine `DiamondCut` events matched the submitted cuts. Several functions changed implementations more than once, accounting for 464 replacements of 299 distinct selectors. The three additions brought the total number of distinct selectors affected to 302.

## Beans Minted

The three BCM transactions minted **0 Beans**.

## Effective

Each change took effect when its BCM transaction executed. Both Unripe Well Convert routes reopened in the first transaction. The final capacity and Fertilizer rules took effect at block 536,334,479.
