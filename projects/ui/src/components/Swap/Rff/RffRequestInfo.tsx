import React from 'react';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { IconButton, Link, Stack, Tooltip, Typography } from '@mui/material';

type InfoProps = {
  announcementUrl: string;
  safeAddress?: string;
};

const RffRequestInfo: React.FC<InfoProps> = ({
  announcementUrl,
  safeAddress,
}) => (
  <Typography color="text.secondary">
    Submit an intent to swap Bean ↔ wstETH. The estimate uses the combined
    reserves of the Well and the{' '}
    {safeAddress ? (
      <Link
        href={`https://app.safe.global/home?safe=arb1:${safeAddress}`}
        target="_blank"
        rel="noreferrer"
        color="primary"
        fontWeight="fontWeightBold"
      >
        RFF Multisig
      </Link>
    ) : (
      'RFF Multisig'
    )}
    .{' '}
    {announcementUrl ? (
      <Link
        href={announcementUrl}
        target="_blank"
        rel="noreferrer"
        color="primary"
        fontWeight="fontWeightBold"
      >
        See EBIP →
      </Link>
    ) : null}
  </Typography>
);

export const RffMinimumReceivedLabel: React.FC = () => (
  <Stack direction="row" alignItems="center" gap={0.25}>
    <Typography color="text.secondary">Minimum received</Typography>
    <Tooltip
      arrow
      title="The minimum is 99% of the estimated RFF output. If only part of your request is filled, the minimum scales with the amount filled. Your approval and selected balance can limit the fill."
    >
      <IconButton
        size="small"
        aria-label="How the minimum is calculated"
        sx={{ p: 0.25, color: 'text.secondary' }}
      >
        <InfoOutlinedIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Tooltip>
  </Stack>
);

export default RffRequestInfo;
