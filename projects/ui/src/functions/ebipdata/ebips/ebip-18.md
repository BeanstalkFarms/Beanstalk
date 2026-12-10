Implemented during the [Reseed on Arbitrum](https://docs.bean.money/almanac/guides/balances/migrate-to-arbitrum) on October 8, 2024 at 20:10 UTC.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

Exclude 11,294,722.670839 [Unripe Beans](https://docs.bean.money/almanac/protocol/glossary#unripe-assets) and their 3,103,598.677721 associated [Ripe Beans](https://docs.bean.money/almanac/protocol/glossary#ripe-assets) from the Arbitrum migration. The excess was held by the Beanstalk contract and belonged to no [Farmer](https://docs.bean.money/almanac/protocol/glossary#farmers).

## Links

- [Original GitHub archive](https://github.com/BeanstalkFarms/Beanstalk-Governance-Proposals/blob/5bc5fb2586572e3dc87f5347f4dfb17c0cf714f4/bip/ebip/ebip-18-burn-excess.md)
- [Original EBIP-18 on Arweave](https://arweave.net/q2W9NcKsljQglNsRnuS3jBJ-XqbVJ_Rbk4KwWCJzBn4)
- [Reseed Mint Transaction](https://arbitrum.blockscout.com/tx/0xe530c3ced2dd6ff9e7e8a4e8b721150ebd3de3420935d9b06ac557f296bb7532)
- [BIP-50 implementation PR](https://github.com/BeanstalkFarms/Beanstalk/pull/909)
- [BCM Emergency Response Procedures](https://docs.bean.money/almanac/governance/beanstalk/bcm-process#emergency-response-procedures)

## Problem

An error in the calculation of Farmer balances at [Replant](https://docs.bean.money/almanac/protocol/glossary#replant) in August 2022 caused Beanstalk to mint more Unripe Beans and associated Ripe Beans than those balances required. The excess remained in the Beanstalk contract.

## Solution

Omit the excess Unripe Beans and their backing from the amounts minted on Arbitrum. The migration therefore creates 3,103,598.677721 fewer [Beans](https://docs.bean.money/almanac/protocol/glossary#bean) than it would have created if it had carried the excess backing over.

## Rationale

The migration gives Beanstalk an opportunity to correct the supply while preserving Farmer balances and their associated backing. The correction takes effect in the migration mint.

## Contract Changes

[BIP-50](https://github.com/BeanstalkFarms/Beanstalk-Governance-Proposals/blob/master/bip/bip-50-reseed-beanstalk.md) used `ReseedBean` at [`0x75C1212d7717f5aAa1179c6a71c9afc56ECddD85`](https://arbiscan.io/address/0x75C1212d7717f5aAa1179c6a71c9afc56ECddD85#code) to initialize Bean and Unripe Bean balances on Arbitrum. EBIP-18 took effect in that mint. There was no standalone burn transaction or separate facet change for EBIP-18.
