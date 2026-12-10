Executed on March 5, 2026 at 19:59 UTC on Ethereum mainnet.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

Remove `transferInternalTokenFrom` from Ethereum mainnet Beanstalk to enforce the transfer restrictions put in place during the Arbitrum migration.

## Links

- [Implementation PR](https://github.com/BeanstalkFarms/Beanstalk/pull/1182)
- [Diamond Cut Transaction](https://etherscan.io/tx/0x76f9f324f6ed1b4549edbfbc16000415ba977236403d5cea5a879a903de9e4d0)
- [BCM Emergency Response Procedures](https://docs.bean.money/almanac/governance/beanstalk/bcm-process#emergency-response-procedures)

## Problem

The migration restricted transfers of [Beans](https://docs.bean.money/almanac/protocol/glossary#bean), BEAN:ETH Well LP, BEAN:wstETH Well LP, and BEAN:3CRV LP on Ethereum mainnet. One Ethereum mainnet transfer function did not enforce the restriction on these assets held in a [Farm Balance](https://docs.bean.money/almanac/protocol/glossary#farm-assets). A whitehat reported the discrepancy through Immunefi.

## Solution

Remove the affected transfer function from Ethereum mainnet Beanstalk. Holders of the restricted assets can no longer use that route to move them from a Farm Balance to an external wallet balance.

## Rationale

Removing that route makes the Ethereum mainnet contract enforce the asset restrictions adopted during migration. The cut is limited to the affected Ethereum mainnet function.

## Contract Changes

### Function Changes

Removed `transferInternalTokenFrom` (`0xd3f4ec6f`) from the Ethereum mainnet Diamond. The existing `L1TokenFacet` at [`0x8F66044a9C95FaE9d38B8Bc30665eE04A2456501`](https://etherscan.io/address/0x8F66044a9C95FaE9d38B8Bc30665eE04A2456501#code) remains in use for its other selectors.

## Beans Minted

None.
