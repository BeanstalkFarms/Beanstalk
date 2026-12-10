Executed on July 4, 2025 at 15:29 UTC on Arbitrum One.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

1. **Batch Plot transfers.** Restore batch [Plot](https://docs.bean.money/almanac/protocol/glossary#plot) transfers with approval checks that account for the total number of [Pods](https://docs.bean.money/almanac/protocol/glossary#pods) transferred in the applicable [Field](https://docs.bean.money/almanac/protocol/glossary#field).
2. **Pod Listing fills.** Require a positive payment to fill a [Pod Listing](https://docs.bean.money/almanac/protocol/glossary#pod-listing) and preserve a remaining listing when its size equals the contract’s rounding threshold.

## Links

- [Implementation PR](https://github.com/BeanstalkFarms/Beanstalk/pull/1174)
- [Marketplace fixes commit 35614ec99](https://github.com/BeanstalkFarms/Beanstalk/commit/35614ec99)
- [Diamond Cut Transaction](https://arbitrum.blockscout.com/tx/0x495819d0884d9b4ea62355821841abaeffbabbd8a015eae46b51028bd4588036)
- [EBIP-20 removal](https://github.com/BeanstalkFarms/Beanstalk/issues/1175)

## Problems

### 1. Batch Plot transfers

EBIP-20 removed batch transfers because the function did not reliably enforce the Plot owner’s approval. [Farmers](https://docs.bean.money/almanac/protocol/glossary#farmers) could still transfer one Plot at a time.

### 2. Pod Listing fills

The listing fill code lacked an explicit positive-payment requirement. Its rounding rule also closed a listing when the unfilled remainder was exactly the threshold.

## Solutions

### 1. Batch Plot transfers

Restore the ability to send multiple Plots in one transaction. A delegate with a finite Pod allowance needs sufficient approval from the owner in that Field. The transfer deducts the total number of Pods in the batch from that allowance. An unlimited approval in that Field remains usable without decrementing it.

### 2. Pod Listing fills

Require the buyer to pay a positive number of [Beans](https://docs.bean.money/almanac/protocol/glossary#bean). Round the fill up to the full listing only when the remainder is strictly below the rounding threshold. At the threshold, a partial fill leaves a remaining listing.

## Rationale

### 1. Batch Plot transfers

Batching lets Farmers move several Plots at once. Counting all Pods against the approval for the same Field lets the owner control how much a delegate can transfer.

### 2. Pod Listing fills

A listing fill should involve a payment. Preserving a remainder at the threshold avoids rounding it away when it reaches the contract’s cutoff.

## Contract Changes

### Facet Changes

| Facet | Action | Previous Implementation | New Implementation |
| --- | --- | --- | --- |
| `MarketplaceFacet` | Add the batch transfer selector and replace 12 existing selectors | [`0xca03ababa37566d89b707878495d9eb8ea48c3c5`](https://arbiscan.io/address/0xca03ababa37566d89b707878495d9eb8ea48c3c5#code) | [`0xFb125Dc8F159191565c48a43D1B6DdB5F32dF815`](https://arbiscan.io/address/0xFb125Dc8F159191565c48a43D1B6DdB5F32dF815#code) |

The previous and replacement Marketplace facets have no externally linked libraries in their verified deployment metadata.

### Function Changes

- Restored `transferPlots` (`0x31ed3796`). Corrected how it supplies `fieldId` and the total transferred to `decrementAllowancePods`. The shared helper now rejects a zero allowance.
- Updated the `fillPodListing` path to reject zero Bean payment and changed the rounding comparison from inclusive to strict. The implementation compares the remaining number of microPods against `1_000_000 / pricePerPod` using integer division.

## Beans Minted

None.
