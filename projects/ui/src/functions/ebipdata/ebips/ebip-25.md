Executed on Arbitrum One at block **528,639,761** on November 29, 2026.

## Submitter

[Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

The BCM temporarily paused Silo Converts from Unripe Beans (urBEAN) to Unripe LP (urLP) and from urLP to urBEAN. Chop, direct Unripe-to-Ripe Converts, and Ripe Well Converts remain available.

## Problem

A report submitted through Beanstalk’s Sherlock bug bounty program identified a vulnerability in the two Unripe Well Convert routes. The affected routes lacked safeguards needed to protect the assets backing Unripe tokens.

## Solution

Both affected routes now revert before executing a Well trade or changing Unripe backing. For both token pairs, `getMaxAmountIn` returns zero and `getAmountOut` reverts. The quote functions therefore reflect the pause alongside the execution function.

## Rationale

Pausing both routes immediately protects Unripe backing while a permanent fix is reviewed. The pause limits the impact on users to the two affected Silo Convert routes and their quotes.

## Contract Changes

The BCM executed a zero-value `diamondCut` on the Beanstalk Diamond with no initializer. The cut replaced three function selectors.

| Function | Selector | Replacement facet |
| --- | --- | --- |
| `convert` | `0xb362a6e8` | [ConvertFacet](https://arbiscan.io/address/0x9B1AF331507AC9Afc26F5e177Da32C79cb964AFc) |
| `getMaxAmountIn` | `0x24dd285c` | [ConvertGettersFacet](https://arbiscan.io/address/0xbbFF270b1296605a28dA108EC833a4c5bF50a64f) |
| `getAmountOut` | `0x4aa06652` | [ConvertGettersFacet](https://arbiscan.io/address/0xbbFF270b1296605a28dA108EC833a4c5bF50a64f) |

The replacement ConvertFacet links to the updated [LibConvert](https://arbiscan.io/address/0xaB4EB1D2fF2C68730Fc99F7b6261eaACf2547e01). The cut preserved Beanstalk’s storage layout.

## Verification

The post-execution review recorded the Safe’s `ExecutionSuccess` and Beanstalk’s `DiamondCut` events, matched all three deployed runtimes to the reviewed build, and confirmed that the BCM retained ownership and that the other 362 selector mappings were unchanged. Read-only calls against live state confirmed the pause in both directions and exercised Chop, direct Unripe-to-Ripe Converts, and a Ripe LP-to-Bean Convert. The local regression run passed 111 tests.

## Beans Minted

**0 Beans.**

## Effective

The pause took effect upon BCM execution. Reopening the routes requires a subsequent upgrade.

## Links

- [Arbitrum execution transaction](https://arbiscan.io/tx/0x6acc9b42610e4b0ba689b258296294f6a80bd47a34947a5b8e7bc47fb83fd66e)
- [BCM Safe transaction, nonce 12](https://app.safe.global/transactions/tx?id=multisig_0xDd5b31E73dB1c566Ca09e1F1f74Df34913DaaF69_0xf5f890f64b09129bf54629912de8da0fe964ab67878e66e812001c945215ddac&safe=arb1:0xDd5b31E73dB1c566Ca09e1F1f74Df34913DaaF69)
- [Beanstalk Diamond on Arbitrum One](https://arbiscan.io/address/0xD1A0060ba708BC4BCD3DA6C37EFa8deDF015FB70)
- [BCM Emergency Response Procedures](https://docs.bean.money/almanac/governance/beanstalk/bcm-process#emergency-response-procedures)
