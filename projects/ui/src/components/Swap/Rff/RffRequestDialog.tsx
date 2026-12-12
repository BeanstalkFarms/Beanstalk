import React, { useCallback, useEffect, useMemo, useState } from 'react';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import {
  Alert,
  Box,
  Button,
  Collapse,
  CircularProgress,
  Divider,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { ethers } from 'ethers';
import { useNavigate } from 'react-router-dom';
import type { Address, Hex } from 'viem';
import { useAccount as useWagmiAccount, useSwitchChain } from 'wagmi';

import {
  StyledDialog,
  StyledDialogContent,
  StyledDialogTitle,
} from '~/components/Common/Dialog';
import { TokenAdornment, TokenSelectDialog } from '~/components/Common/Form';
import { BalanceFrom } from '~/components/Common/Form/BalanceFromRow';
import { TokenSelectMode } from '~/components/Common/Form/TokenSelectDialog';
import WalletButton from '~/components/Common/Connection/WalletButton';
import useFarmerBalances from '~/hooks/farmer/useFarmerBalances';
import useAccount from '~/hooks/ledger/useAccount';
import { useSigner } from '~/hooks/ledger/useSigner';
import useSdk from '~/hooks/sdk';
import type { TokenInstance } from '~/hooks/beanstalk/useTokens';
import useRffTurnstile from '~/hooks/rff/useRffTurnstile';
import { RffSessionManager } from '~/lib/Rff/session';
import useRffApproval from '~/hooks/rff/useRffApproval';
import { rffQueryKeys, useRffConfig } from '~/hooks/rff/useRff';
import { rffApi } from '~/lib/Rff/runtime';
import useRffQuote, { isQuoteFresh } from '~/hooks/rff/useRffQuote';
import {
  buildRffRequest,
  buildRffSwapRequestTypedData,
  minimumAmountOut,
  randomRffNonce,
  RFF_SLIPPAGE_BPS,
} from '~/lib/Rff/request';
import { displayFullBN, getTokenIndex } from '~/util';

import {
  balanceForSource,
  balanceModeForSource,
  isRffChain,
  recipientForConnectedAccount,
} from './model';
import RffRequestInfo, { RffMinimumReceivedLabel } from './RffRequestInfo';

type Props = {
  open: boolean;
  onClose: () => void;
  announcementUrl: string;
};

function errorMessage(error: unknown): string {
  if (typeof error === 'string' && error) return error;
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.';
}

const RffRequestDialog: React.FC<Props> = ({
  open,
  onClose,
  announcementUrl,
}) => {
  const sdk = useSdk();
  const account = useAccount();
  const { chainId } = useWagmiAccount();
  const { isPending: isSwitchingChain, switchChain } = useSwitchChain();
  const { data: signer } = useSigner();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const balances = useFarmerBalances();
  const { data: config, error: configError } = useRffConfig(open);
  const turnstile = useRffTurnstile(config?.turnstileSiteKey, open);

  const [tokenIn, setTokenIn] = useState(sdk.tokens.BEAN);
  const [source, setSource] = useState(BalanceFrom.EXTERNAL);
  const [amount, setAmount] = useState('');
  const [recipient, setRecipient] = useState(
    recipientForConnectedAccount(account)
  );
  const [advanced, setAdvanced] = useState(false);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [requestId, setRequestId] = useState<Hex | null>(null);

  useEffect(() => {
    setRecipient(recipientForConnectedAccount(account));
  }, [account, open]);

  useEffect(() => {
    if (!open) {
      setAmount('');
      setSubmitError(null);
      setRequestId(null);
      setAdvanced(false);
    }
  }, [open]);

  const tokenOut = tokenIn.equals(sdk.tokens.BEAN)
    ? sdk.tokens.WSTETH
    : sdk.tokens.BEAN;
  const tokenBalance = balanceForSource(
    balances?.[getTokenIndex(tokenIn)],
    source
  );

  const amountIn = useMemo(() => {
    try {
      if (!amount || !new RegExp('^\\d*\\.?\\d+$').test(amount)) return 0n;
      return BigInt(tokenIn.fromHuman(amount).toBlockchain().toString());
    } catch {
      return 0n;
    }
  }, [amount, tokenIn]);

  const {
    quote,
    error: quoteError,
    loading: quoteLoading,
    refresh,
  } = useRffQuote(
    {
      tokenIn: tokenIn.address as Address,
      tokenOut: tokenOut.address as Address,
      amountIn,
    },
    open && !requestId ? config?.safeAddress : undefined,
    turnstile.getToken
  );

  const balanceIsEnough =
    amountIn > 0n &&
    tokenBalance.gte(tokenIn.fromBlockchain(amountIn).toHuman());
  const recipientIsValid = ethers.utils.isAddress(recipient);
  const sourceMode = balanceModeForSource(source);
  const isCorrectChain = !!config && isRffChain(chainId, config.chainId);
  const approval = useRffApproval({
    token: tokenIn.address as Address,
    safeAddress: config?.safeAddress,
    sourceMode,
    requestedAmountIn: amountIn,
    expectedChainId: config?.chainId,
  });

  const quoteIsCurrent = isQuoteFresh(quote);
  const minAmountOut = quoteIsCurrent
    ? minimumAmountOut(quote.amountOut, RFF_SLIPPAGE_BPS)
    : 0n;
  const formatTokenAmount = (value: bigint) =>
    displayFullBN(tokenOut.fromBlockchain(value), 6);

  const handleTokenSelected = useCallback(
    (selected: Set<TokenInstance>) => {
      const selectedToken = Array.from(selected)[0];
      if (!selectedToken) return;
      setTokenIn(
        selectedToken.address.toLowerCase() ===
          sdk.tokens.BEAN.address.toLowerCase()
          ? sdk.tokens.BEAN
          : sdk.tokens.WSTETH
      );
    },
    [sdk.tokens.BEAN, sdk.tokens.WSTETH]
  );

  const handleSubmit = async () => {
    if (
      !account ||
      !signer ||
      !config ||
      amountIn <= 0n ||
      !isQuoteFresh(quote)
    )
      return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      if (!isCorrectChain) {
        throw new Error('Switch to Arbitrum One before submitting.');
      }
      await new RffSessionManager(rffApi).ensureSession({
        requester: account as Address,
        signMessage: async (message) =>
          (await signer.signMessage(message)) as Hex,
        getTurnstileToken: turnstile.getToken,
      });
      // Keep the user-reviewed quote fixed across both wallet prompts.
      if (!isQuoteFresh(quote)) return;

      const request = buildRffRequest({
        requester: account as Address,
        recipient: recipient as Address,
        tokenIn: tokenIn.address as Address,
        requestedAmountIn: amountIn,
        quotedAmountOut: quote.amountOut,
        sourceMode,
        slippageBps: RFF_SLIPPAGE_BPS,
        nonce: randomRffNonce(),
        nowSeconds: Math.floor(Date.now() / 1_000),
      });

      const typedData = buildRffSwapRequestTypedData(
        request,
        config.safeAddress
      );
      const signature = (await (
        signer as ethers.providers.JsonRpcSigner
      )._signTypedData(
        typedData.domain,
        typedData.types as unknown as Record<string, ethers.TypedDataField[]>,
        typedData.message
      )) as Hex;
      if (!isQuoteFresh(quote)) return;
      const turnstileToken = await turnstile.getToken();
      if (!isQuoteFresh(quote)) return;
      const response = await rffApi.createRequest(
        request,
        signature,
        turnstileToken
      );
      setRequestId(response.requestId);
      await queryClient.invalidateQueries({
        queryKey: rffQueryKeys.requests(account),
      });
    } catch (error) {
      setSubmitError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const requestReady =
    !!account &&
    !!signer &&
    !!config &&
    isCorrectChain &&
    amountIn > 0n &&
    balanceIsEnough &&
    recipientIsValid &&
    minAmountOut > 0n &&
    approval.isApproved;

  return (
    <>
      <StyledDialog
        open={open}
        onClose={submitting ? undefined : onClose}
        fullWidth
        maxWidth="sm"
      >
        <StyledDialogTitle onClose={submitting ? undefined : onClose}>
          Request a Fill
        </StyledDialogTitle>
        <StyledDialogContent sx={{ px: 2, pb: 2 }}>
          {requestId ? (
            <Stack alignItems="center" textAlign="center" gap={2} py={5}>
              <CheckCircleRoundedIcon color="primary" sx={{ fontSize: 64 }} />
              <Box>
                <Typography variant="h3">Request submitted</Typography>
                <Typography color="text.secondary" mt={0.5}>
                  Your request is pending review and expires in one month.
                </Typography>
              </Box>
              <Button
                variant="contained"
                onClick={() => navigate(`/balances?request=${requestId}`)}
              >
                See request →
              </Button>
            </Stack>
          ) : (
            <Stack gap={2}>
              <RffRequestInfo
                announcementUrl={announcementUrl}
                safeAddress={config?.safeAddress}
              />

              <TokenSelectDialog
                title="Select Input"
                open={selectorOpen}
                handleClose={() => setSelectorOpen(false)}
                handleSubmit={handleTokenSelected}
                selected={[{ token: tokenIn }]}
                balances={balances}
                tokenList={[sdk.tokens.BEAN, sdk.tokens.WSTETH]}
                mode={TokenSelectMode.SINGLE}
                balanceFrom={source}
                setBalanceFrom={setSource}
                balanceFromOptions={[
                  BalanceFrom.EXTERNAL,
                  BalanceFrom.INTERNAL,
                ]}
              />

              <Stack gap={0.75}>
                <Stack direction="row" justifyContent="space-between">
                  <Typography fontWeight="fontWeightBold">Input</Typography>
                  <Button
                    variant="text"
                    size="small"
                    onClick={() => setAmount(tokenBalance.toFixed())}
                    disabled={submitting || tokenBalance.lte(0)}
                    sx={{ minWidth: 0, height: 'auto', p: 0 }}
                  >
                    Max
                  </Button>
                </Stack>
                <TextField
                  disabled={submitting}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0"
                  fullWidth
                  error={amountIn > 0n && !balanceIsEnough}
                  helperText={
                    amountIn > 0n && !balanceIsEnough
                      ? `Exceeds ${
                          source === BalanceFrom.EXTERNAL
                            ? 'Circulating'
                            : 'Farm'
                        } Balance`
                      : `Balance: ${displayFullBN(tokenBalance, tokenIn.displayDecimals)}`
                  }
                  InputProps={{
                    endAdornment: (
                      <TokenAdornment
                        token={tokenIn}
                        balanceFrom={source}
                        onClick={() => {
                          if (!submitting) setSelectorOpen(true);
                        }}
                      />
                    ),
                  }}
                />
              </Stack>

              <Box
                sx={{
                  border: '1px solid',
                  borderColor: 'text.light',
                  borderRadius: 1,
                  p: 1.5,
                }}
              >
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  gap={2}
                >
                  <Box>
                    <Typography color="text.secondary" variant="bodySmall">
                      Estimated output
                    </Typography>
                    <Typography
                      variant="h4"
                      title={
                        quoteIsCurrent
                          ? tokenOut.fromBlockchain(quote.amountOut).toHuman()
                          : undefined
                      }
                    >
                      {quoteLoading ? (
                        <CircularProgress size={18} />
                      ) : quoteIsCurrent ? (
                        formatTokenAmount(quote.amountOut)
                      ) : (
                        '—'
                      )}
                    </Typography>
                  </Box>
                  <TokenAdornment token={tokenOut} />
                </Stack>
                <Divider sx={{ my: 1.25 }} />
                <Stack direction="row" justifyContent="space-between">
                  <RffMinimumReceivedLabel />
                  <Typography
                    title={
                      quoteIsCurrent
                        ? tokenOut.fromBlockchain(minAmountOut).toHuman()
                        : undefined
                    }
                  >
                    {quoteIsCurrent
                      ? `${formatTokenAmount(minAmountOut)} ${tokenOut.symbol}`
                      : '—'}
                  </Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography color="text.secondary">Slippage</Typography>
                  <Typography>
                    {(RFF_SLIPPAGE_BPS / 100).toFixed(1)}%
                  </Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography color="text.secondary">Destination</Typography>
                  <Typography>Circulating Balance</Typography>
                </Stack>
              </Box>

              <Box>
                <Button
                  variant="text"
                  color="secondary"
                  fullWidth
                  onClick={() => setAdvanced((value) => !value)}
                  endIcon={
                    <ExpandMoreRoundedIcon
                      sx={{
                        transform: advanced ? 'rotate(180deg)' : 'none',
                        transition: 'transform 150ms ease',
                      }}
                    />
                  }
                  sx={{ justifyContent: 'space-between', px: 0 }}
                >
                  Advanced
                </Button>
                <Collapse in={advanced}>
                  <Stack gap={1.5} pt={1}>
                    <TextField
                      disabled={submitting}
                      label="Recipient"
                      value={recipient}
                      onChange={(event) => setRecipient(event.target.value)}
                      error={!!recipient && !recipientIsValid}
                      helperText={
                        recipient && !recipientIsValid
                          ? 'Enter a valid wallet address'
                          : 'Receives the output in Circulating Balance'
                      }
                      fullWidth
                    />
                    <TextField
                      label="Expiration"
                      value="1 month"
                      fullWidth
                      InputProps={{ readOnly: true }}
                    />
                  </Stack>
                </Collapse>
              </Box>

              <div ref={turnstile.containerRef} />
              {quoteError && (
                <Alert
                  severity="warning"
                  action={
                    <Button
                      color="inherit"
                      disabled={submitting}
                      onClick={() => {
                        setSubmitError(null);
                        refresh();
                      }}
                    >
                      Refresh quote
                    </Button>
                  }
                >
                  {quoteError.message}
                </Alert>
              )}
              {configError || submitError || approval.error ? (
                <Alert severity="error">
                  {errorMessage(configError || submitError || approval.error)}
                </Alert>
              ) : null}

              {!account ? (
                <WalletButton
                  showFullText
                  variant="contained"
                  color="primary"
                />
              ) : !isCorrectChain && config ? (
                <Button
                  variant="contained"
                  color="primary"
                  fullWidth
                  disabled={isSwitchingChain}
                  onClick={() => switchChain({ chainId: config.chainId })}
                  startIcon={
                    isSwitchingChain ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : undefined
                  }
                >
                  {isSwitchingChain ? 'Switching…' : 'Switch to Arbitrum One'}
                </Button>
              ) : (
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={1}>
                  <Button
                    variant={approval.isApproved ? 'outlined' : 'contained'}
                    color="primary"
                    fullWidth
                    disabled={
                      amountIn <= 0n ||
                      !balanceIsEnough ||
                      !config ||
                      !approval.isCorrectChain ||
                      approval.isApproving ||
                      approval.isApproved
                    }
                    onClick={() => approval.approve()}
                    startIcon={
                      approval.isApproving ? (
                        <CircularProgress size={16} color="inherit" />
                      ) : approval.isApproved ? (
                        <CheckCircleRoundedIcon />
                      ) : undefined
                    }
                  >
                    {approval.isApproved
                      ? 'Approved'
                      : approval.isApproving
                        ? 'Approving…'
                        : `Approve ${tokenIn.symbol}`}
                  </Button>
                  <Tooltip
                    title={
                      !approval.isApproved
                        ? 'Approve the exact input amount first.'
                        : ''
                    }
                  >
                    <Box width="100%">
                      <Button
                        variant="contained"
                        color="primary"
                        fullWidth
                        disabled={!requestReady || submitting}
                        onClick={handleSubmit}
                        startIcon={
                          submitting ? (
                            <CircularProgress size={16} color="inherit" />
                          ) : undefined
                        }
                      >
                        {submitting ? 'Submitting…' : 'Request for Fill'}
                      </Button>
                    </Box>
                  </Tooltip>
                </Stack>
              )}
            </Stack>
          )}
        </StyledDialogContent>
      </StyledDialog>
    </>
  );
};

export default RffRequestDialog;
