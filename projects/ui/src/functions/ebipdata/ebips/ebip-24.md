The fee mint executed on November 22, 2026 at 00:58 UTC. The bounty-reserve transfer executed on December 9, 2026 at 18:00 UTC. Both transactions were on Arbitrum One.

**Submitter:** [Beanstalk Community Multisig (BCM)](https://docs.bean.money/almanac/protocol/glossary#beanstalk-community-multisig)

## Summary

1. **Bug bounty migration.** Move Beanstalk’s bug bounty from Immunefi to [Sherlock](https://app.sherlock.xyz/bug-bounties/a80bd46f-8b8a-45f7-a245-563d41566d69) and move the existing [Bean](https://docs.bean.money/almanac/protocol/glossary#bean) bounty reserve to the Beanstalk Sherlock Committee Multisig (BSCM).
2. **Sherlock program fee.** Mint 79,000 Beans to fund Sherlock’s $12,000 USD program fee from a separate allocation.

## Links

- [Original EBIP-24 and implementation package](https://github.com/BeanstalkFarms/Beanstalk/pull/1201)
- [Fee Mint Transaction](https://arbitrum.blockscout.com/tx/0x31e1f3fb5aff4183466ae8e71bbc6c65267b13352c54a9fbf219c80f9f2e10e7)
- [Fee Funding Exchange](https://arbitrum.blockscout.com/tx/0x0d345fa9419d7ac8659282c8831998e2d25ed9fcafc60d2d395c79add68a9e3e)
- [Bounty Reserve Transfer](https://arbitrum.blockscout.com/tx/0x52292ff30268135d8d5d2ce79ad2a0c52fe34f6bb741f1335615d36dcbabb863)
- [Prior Immunefi program](https://immunefi.com/bug-bounty/beanstalk/information/)

## Problems

### 1. Bug bounty migration

After the Immunefi program closed, Beanstalk needed a provider to receive and triage vulnerability reports. The [Beanstalk Immunefi Committee Multisig (BICM)](https://docs.bean.money/almanac/governance/beanstalk/bicm-dashboard) also held an existing reserve intended for researcher rewards.

### 2. Sherlock program fee

Sherlock charges $12,000 USD to operate the program. Beanstalk needed a separate source of funds for that fee to preserve the bounty reserve for researchers.

## Solutions

### 1. Bug bounty migration

Use Sherlock for new vulnerability reports. The program carries forward substantially similar terms with targeted amendments informed by Beanstalk’s experience on Immunefi. Researchers should use the live program page for the current scope, terms, and submission process.

The BICM transferred 2,314,136 Beans to the BSCM on December 9, 2026. The destination for researcher payout reserves is [`0x368C6876E71D6a19B14d5D76E297659477793645`](https://app.safe.global/home?safe=arb1:0x368C6876E71D6a19B14d5D76E297659477793645) on Arbitrum One. [Reserve transfer](https://arbitrum.blockscout.com/tx/0x52292ff30268135d8d5d2ce79ad2a0c52fe34f6bb741f1335615d36dcbabb863)

### 2. Sherlock program fee

Mint 79,000 Beans on Arbitrum One to [`0xEEd9BCBE19bCFB43C04cBa2c40B497f3b0fCAE3D`](https://arbiscan.io/address/0xEEd9BCBE19bCFB43C04cBa2c40B497f3b0fCAE3D) to fund the program fee. After the mint, the recipient exchanged 79,000 Beans for approximately 6.743053 wstETH with the Request for Fill Multisig in a separate transaction. The exchange records the fee-funding proceeds. Settlement of the Sherlock invoice is a separate step. [Fee funding exchange](https://arbitrum.blockscout.com/tx/0x0d345fa9419d7ac8659282c8831998e2d25ed9fcafc60d2d395c79add68a9e3e)

## Rationale

### 1. Bug bounty migration

Sherlock gives researchers a continuing channel to report vulnerabilities and gives Beanstalk a provider to triage them. The BCM cited Pinto’s experience with Sherlock in choosing the provider. Moving the existing reserve preserves funding for researcher rewards under the new program.

### 2. Sherlock program fee

Funding the program fee with a dedicated mint preserves the allocation for researcher payouts. The BCM also cited the lower cost of Sherlock as a reason for the migration.

## Contract Changes

### Initialization

The Safe batch deployed `InitMint` at [`0xcf5A31288e178699c78D93E6f01efF7691b70D3F`](https://arbiscan.io/address/0xcf5A31288e178699c78D93E6f01efF7691b70D3F#code) and invoked it through `diamondCut` on Arbitrum Beanstalk. The initializer minted 79,000 BEAN (`79,000,000,000` base units) to the fee-funding recipient. The cut contained no facet actions. The bounty-reserve transfer was a separate Safe transaction.

## Beans Minted

79,000 Beans on Arbitrum One.
