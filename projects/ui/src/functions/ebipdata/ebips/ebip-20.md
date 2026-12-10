Executed on June 18, 2025 at 09:23 UTC on Arbitrum One.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

Temporarily remove batch [Plot](https://docs.bean.money/almanac/protocol/glossary#plot) transfers to protect [Farmers](https://docs.bean.money/almanac/protocol/glossary#farmers) from transfers they did not authorize.

## Links

- [Original EBIP-20](https://github.com/BeanstalkFarms/Beanstalk/issues/1175)
- [Diamond Cut Transaction](https://arbiscan.io/tx/0x61d1acf90ba76cb840e3f2207d9c24ccae6c4245424ac15f5584fc20371873a2)
- [BCM Emergency Response Procedures](https://docs.bean.money/almanac/governance/beanstalk/bcm-process#emergency-response-procedures)
- [EBIP-21 restoration](https://github.com/BeanstalkFarms/Beanstalk/pull/1174)

## Problem

After Reseed, the batch transfer function did not reliably enforce the Plot owner’s approval. A Farmer’s Plots could therefore be transferred without their authorization.

## Solution

Disable batch Plot transfers while the approval check is repaired. The single-Plot transfer function remains available. EBIP-21 subsequently restored batch transfers.

## Rationale

Removing the affected function immediately protects Plot owners and preserves the single-Plot transfer route while a fix is prepared.

## Contract Changes

### Function Changes

The Diamond cut removed `transferPlots` (`0x31ed3796`) from the Diamond. The `MarketplaceFacet` at [`0xca03ababa37566d89b707878495d9eb8ea48c3c5`](https://arbiscan.io/address/0xca03ababa37566d89b707878495d9eb8ea48c3c5#code) continues to serve the other marketplace selectors.

## Beans Minted

None.
