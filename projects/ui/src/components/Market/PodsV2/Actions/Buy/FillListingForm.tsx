import { Stack, Typography } from '@mui/material';
import { Form, Formik, FormikHelpers, FormikProps } from 'formik';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import BigNumber from 'bignumber.js';
import {
  BeanstalkSDK,
  FarmFromMode,
  FarmToMode,
  ERC20Token,
  NativeToken,
} from '@beanstalk/sdk';
import { TokenSelectMode } from '~/components/Common/Form/TokenSelectDialog';
import TransactionToast from '~/components/Common/TxnToast';
import {
  FormStateNew,
  SettingInput,
  SlippageSettingsFragment,
  SmartSubmitButton,
  TokenSelectDialog,
  TxnSeparator,
  TxnSettings,
} from '~/components/Common/Form';
import useFarmerBalances from '~/hooks/farmer/useFarmerBalances';
import useTokenMap from '~/hooks/chain/useTokenMap';
import useToggle from '~/hooks/display/useToggle';
import { useSigner } from '~/hooks/ledger/useSigner';
import { useBeanstalkContract } from '~/hooks/ledger/useContract';
import { Beanstalk } from '~/generated';
import usePreferredToken from '~/hooks/farmer/usePreferredToken';
import { useFetchFarmerField } from '~/state/farmer/field/updater';
import { useFetchFarmerBalances } from '~/state/farmer/balances/updater';
import {
  displayBN,
  displayFullBN,
  getTokenIndex,
  MinBN,
  tokenIshEqual,
  transform,
} from '~/util';
import { ZERO_BN } from '~/constants';
import { PodListing } from '~/state/farmer/market';
import { FC } from '~/types';
import useFormMiddleware from '~/hooks/ledger/useFormMiddleware';
import TokenOutput from '~/components/Common/Form/TokenOutput';
import useSdk from '~/hooks/sdk';
import useAccount from '~/hooks/ledger/useAccount';
import { BalanceFrom } from '~/components/Common/Form/BalanceFromRow';
import { TokenInstance, useBalanceTokens } from '~/hooks/beanstalk/useTokens';
import { QuoteHandlerWithParams } from '~/hooks/ledger/useQuoteWithParams';
import { useAppSelector } from '~/state';
import { useMinTokensIn } from '~/hooks/beanstalk/useMinTokensIn';
import TokenQuoteProviderWithParams from '~/components/Common/Form/TokenQuoteProviderWithParams';
import { getBeanSwapOperationWithQuote } from '~/lib/Beanstalk/swap';

import {
  getListingFill,
  getMaxListingBeans,
  getPodPayment,
} from './podListing';

export type FillListingFormValues = FormStateNew & {
  settings: SlippageSettingsFragment;
};

type QuoterHandlerParams = {
  slippage: number;
};

type FillListingQuoter = QuoteHandlerWithParams<QuoterHandlerParams>;

const FillListingV2Form: FC<
  FormikProps<FillListingFormValues> & {
    podListing: PodListing;
    contract: Beanstalk;
    handleQuote: FillListingQuoter;
    account?: string;
    sdk: BeanstalkSDK;
  }
> = ({
  // Formik
  values,
  setFieldValue,
  isSubmitting,
  //
  podListing,
  contract,
  handleQuote,
  account,
  sdk,
}) => {
  /// State
  const [isTokenSelectVisible, handleOpen, hideTokenSelect] = useToggle();

  // tokens
  const { BEAN, ETH, WETH } = useBalanceTokens();

  const tokenList = useMemo(() => [BEAN, ETH, WETH], [BEAN, ETH, WETH]);
  const erc20TokenMap = useTokenMap<ERC20Token | NativeToken>(tokenList);

  /// Farmer
  const balances = useFarmerBalances();

  /// Beanstalk
  const beanstalkField = useAppSelector((s) => s._beanstalk.field);

  /// Derived
  const input = values.tokens[0];
  const tokenIn = input.token;
  const tokenInBalance = balances[getTokenIndex(tokenIn)];
  const slippage = values.settings.slippage;
  const direct = tokenIshEqual(tokenIn, BEAN);
  const payment = getPodPayment(input, BEAN, tokenInBalance);
  const fill = payment && getListingFill(podListing, payment.beans);
  const placeInLine = podListing.index
    .plus(podListing.start)
    .minus(beanstalkField.harvestableIndex);
  const minAmountIn = useMinTokensIn(tokenIn, BEAN);
  const quoterParams = useMemo(() => ({ slippage }), [slippage]);

  const handleSelectTokens = useCallback(
    (tokens: Set<TokenInstance>) => {
      const [token] = tokens;
      if (token && !tokenIshEqual(token, tokenIn)) {
        setFieldValue('tokens', [{ token, amount: undefined }]);
      }
    },
    [tokenIn, setFieldValue]
  );

  // Direct BEAN fills need no asynchronous quote, even after a Formik reset.
  const maxBeans = useMemo(() => getMaxListingBeans(podListing), [podListing]);
  const [swapMax, setSwapMax] = useState<BigNumber>();
  const [swapError, setSwapError] = useState(false);
  const maxAmountIn = direct ? maxBeans : swapMax;
  useEffect(() => {
    setSwapMax(undefined);
    setSwapError(false);
    if (direct || !account || !maxBeans.gt(0)) return;

    let active = true;
    sdk.beanSwap.quoter
      .route(BEAN, tokenIn, transform(maxBeans, 'tokenValue', BEAN), slippage)
      .then((estimate) => {
        if (active)
          setSwapMax(transform(estimate.minBuyAmount, 'bnjs', tokenIn));
      })
      .catch(() => {
        if (active) setSwapError(true);
      });
    return () => {
      active = false;
    };
  }, [BEAN, account, direct, maxBeans, tokenIn, sdk, slippage]);

  return (
    <Form autoComplete="off">
      <TokenSelectDialog
        open={isTokenSelectVisible}
        handleClose={hideTokenSelect}
        handleSubmit={handleSelectTokens}
        selected={values.tokens}
        balances={balances}
        tokenList={Object.values(erc20TokenMap)}
        mode={TokenSelectMode.SINGLE}
        balanceFrom={BalanceFrom.TOTAL}
      />
      <Stack gap={1}>
        <TokenQuoteProviderWithParams<{ slippage: number }>
          key={getTokenIndex(tokenIn)}
          name="tokens.0"
          tokenOut={BEAN}
          disabled={!account || !maxAmountIn?.gt(0)}
          min={minAmountIn}
          max={MinBN(maxAmountIn || ZERO_BN, tokenInBalance?.total || ZERO_BN)}
          params={quoterParams}
          balance={tokenInBalance || undefined}
          state={values.tokens[0]}
          showTokenSelect={handleOpen}
          handleQuote={handleQuote}
          balanceFrom={BalanceFrom.TOTAL}
          size="small"
        />
        {swapError || fill?.error || !maxBeans.gt(0) ? (
          <Typography variant="body2" color="error">
            {swapError
              ? 'Unable to quote this token. Try paying with BEAN.'
              : fill?.error || 'This listing is too small to fill.'}
          </Typography>
        ) : null}
        {fill?.pods && payment ? (
          <>
            <TxnSeparator mt={0} />
            <TokenOutput size="small">
              <TokenOutput.Row
                token={sdk.tokens.PODS}
                amount={fill.pods}
                amountTooltip={
                  <>
                    {displayFullBN(payment.beans, 6)} BEAN at{' '}
                    {displayFullBN(podListing.pricePerPod, 6)} BEAN per Pod
                    <br />
                    {displayFullBN(fill.pods, 6)} Pods
                  </>
                }
                amountSuffix={` @ ${displayBN(placeInLine)}`}
                size="small"
              />
            </TokenOutput>
          </>
        ) : null}
        <SmartSubmitButton
          type="submit"
          variant="contained"
          color="primary"
          disabled={isSubmitting || !fill?.pods || !maxAmountIn?.gt(0)}
          loading={isSubmitting}
          contract={contract}
          tokens={fill?.pods && payment ? payment.approvalTokens : []}
          mode="auto"
        >
          Fill
        </SmartSubmitButton>
      </Stack>
    </Form>
  );
};

// ---------------------------------------------------

const useFillListingPreferredTokens = () => {
  const { BEAN, ETH, WETH } = useBalanceTokens();

  return useMemo(
    () => [
      {
        token: BEAN,
        minimum: new BigNumber(0.000001), // One microBean
      },
      {
        token: ETH,
        minimum: new BigNumber(0.001), // ~$2-4
      },
      {
        token: WETH,
        minimum: new BigNumber(0.001), // ~$2-4
      },
    ],
    [BEAN, ETH, WETH]
  );
};

const FillListingForm: FC<{
  podListing: PodListing;
  onFilled: (id: string) => void;
}> = ({ podListing, onFilled }) => {
  /// Tokens
  const preferredTokens = useFillListingPreferredTokens();

  /// Ledger
  const { data: signer } = useSigner();
  const beanstalk = useBeanstalkContract(signer);
  const sdk = useSdk();

  const Bean = sdk.tokens.BEAN;

  /// Farmer
  const account = useAccount();
  const balances = useFarmerBalances();
  const [refetchFarmerField] = useFetchFarmerField();
  const [refetchFarmerBalances] = useFetchFarmerBalances();

  /// Form
  const middleware = useFormMiddleware();
  const baseToken = usePreferredToken(preferredTokens, 'use-best');
  const initialValues: FillListingFormValues = useMemo(
    () => ({
      settings: {
        slippage: 0.1,
      },
      tokens: [
        {
          token: baseToken as ERC20Token | NativeToken,
          amount: undefined,
        },
      ],
    }),
    [baseToken]
  );

  /// Handlers
  /// Does not execute for _tokenIn === BEAN
  const handleQuote: FillListingQuoter = useCallback(
    async (_tokenIn, _amountIn, _tokenOut, { slippage }) => {
      if (!account) {
        throw new Error('Signer required');
      }

      const amountIn = transform(_amountIn, 'tokenValue', _tokenIn);

      const quote = await sdk.beanSwap.quoter.route(
        _tokenIn,
        _tokenOut,
        amountIn,
        slippage
      );

      return {
        amountOut: transform(quote.buyAmount, 'bnjs', _tokenOut),
        beanSwapQuote: quote,
      };
    },
    [sdk, account]
  );

  const onSubmit = useCallback(
    async (
      values: FillListingFormValues,
      formActions: FormikHelpers<FillListingFormValues>
    ) => {
      let txToast;
      try {
        await middleware.before();
        if (!signer || !account) throw new Error('Connect a wallet');
        if (values.tokens.length !== 1)
          throw new Error('Only one input token supported');

        const formData = values.tokens[0];
        const { token: tokenIn, amount: amountIn } = formData;
        const payment = getPodPayment(
          formData,
          Bean,
          balances[getTokenIndex(tokenIn)]
        );
        if (!amountIn || !payment)
          throw new Error('Check your balance and payment amount.');
        const { beans: amountBeans, fromMode, direct } = payment;
        const fill = getListingFill(podListing, amountBeans);
        if (!fill.pods) throw new Error(fill.error);

        let farm;
        let finalFromMode: FarmFromMode;

        txToast = new TransactionToast({
          loading: `Buying ${displayFullBN(fill.pods, 6)} Pods for ${displayFullBN(amountBeans, 6)} BEAN...`,
          success: 'Fill successful.',
        });

        if (direct) {
          finalFromMode = fromMode;
          farm = sdk.farm.create();
        } else {
          farm = sdk.farm.createAdvancedFarm();
          const swap = getBeanSwapOperationWithQuote(
            formData.beanSwapQuote,
            tokenIn,
            sdk.tokens.BEAN,
            amountIn,
            amountBeans,
            values.settings.slippage,
            account,
            fromMode,
            FarmToMode.INTERNAL
          );

          if (!swap) {
            throw new Error('No swap found');
          }

          farm.add([...swap.getFarm().generators]);

          // At the end of the Swap step, the assets will be in our INTERNAL balance.
          // The Swap decides where to route them from (see handleQuote).
          finalFromMode = FarmFromMode.INTERNAL_TOLERANT;
        }

        console.debug(
          `[FillListing] using FarmFromMode = ${finalFromMode}`,
          podListing
        );

        const to6DecimalStr = (amount: BigNumber | number) => {
          const amountStr = amount.toString();
          return Bean.fromHuman(amountStr).toBlockchain();
        };

        farm.add((amountInStep) =>
          beanstalk.interface.encodeFunctionData('fillPodListing', [
            {
              lister: podListing.account,
              fieldId: '0',
              index: to6DecimalStr(podListing.index),
              start: to6DecimalStr(podListing.start),
              podAmount: to6DecimalStr(podListing.amount),
              pricePerPod: to6DecimalStr(podListing.pricePerPod),
              maxHarvestableIndex: to6DecimalStr(
                podListing.maxHarvestableIndex
              ),
              minFillAmount: to6DecimalStr(podListing.minFillAmount),
              mode: podListing.mode,
            },
            amountInStep,
            finalFromMode,
          ])
        );

        const amountInTV = transform(amountIn, 'tokenValue', tokenIn);
        const txn = await farm.execute(amountInTV, {
          slippage: values.settings.slippage,
        });

        txToast.confirming(txn);
        const receipt = await txn.wait();

        txToast.success(receipt);
        onFilled(podListing.id);

        // A failed refresh must not report a confirmed purchase as failed.
        await Promise.all([
          refetchFarmerField(),
          refetchFarmerBalances(),
        ]).catch((error) =>
          console.error('Failed to refresh Pod balances', error)
        );
      } catch (err) {
        console.error(err);
        if (txToast) {
          txToast.error(err);
        } else {
          const errorToast = new TransactionToast({});
          errorToast.error(err);
        }
      } finally {
        formActions.setSubmitting(false);
      }
    },
    [
      middleware,
      Bean,
      podListing,
      signer,
      onFilled,
      refetchFarmerField,
      refetchFarmerBalances,
      balances,
      sdk,
      beanstalk.interface,
      account,
    ]
  );

  return (
    <Formik<FillListingFormValues>
      enableReinitialize
      initialValues={initialValues}
      onSubmit={onSubmit}
    >
      {(formikProps: FormikProps<FillListingFormValues>) => (
        <>
          <TxnSettings placement="condensed-form-top-right">
            <SettingInput
              name="settings.slippage"
              label="Slippage Tolerance"
              endAdornment="%"
            />
          </TxnSettings>
          <FillListingV2Form
            podListing={podListing}
            handleQuote={handleQuote}
            contract={beanstalk}
            account={account}
            sdk={sdk}
            {...formikProps}
          />
        </>
      )}
    </Formik>
  );
};

export default FillListingForm;
