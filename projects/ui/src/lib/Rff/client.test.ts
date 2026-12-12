import { describe, expect, it } from 'vitest';

import { RffApiClient, RffApiError } from './client';
import { BalanceMode, BEAN_ADDRESS, WSTETH_ADDRESS } from './request';

const REQUEST = {
  requester: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  recipient: '0x2222222222222222222222222222222222222222',
  tokenIn: BEAN_ADDRESS,
  tokenOut: WSTETH_ADDRESS,
  requestedAmountIn: 1_000_000n,
  minAmountOutAtRequestedIn: 300_000_000_000_000n,
  sourceMode: BalanceMode.EXTERNAL,
  destinationMode: BalanceMode.EXTERNAL,
  nonce: 12_345n,
  deadline: 2_000_000_000n,
} as const;

describe('RFF API client', () => {
  it('requests the exact input in base units and preserves the full output precision', async () => {
    const input = {
      tokenIn: BEAN_ADDRESS,
      tokenOut: WSTETH_ADDRESS,
      amountIn: 136_106_922_811n,
    };
    const client = new RffApiClient(
      'https://rff.bean.money',
      async (url, init) => {
        const request = new Request(url, init);
        expect(request.url).toBe('https://rff.bean.money/v1/quote');
        expect(request.method).toBe('POST');
        expect(await request.json()).toEqual({
          ...input,
          amountIn: '136106922811',
          turnstileToken: 'quote-token',
        });
        return Response.json({
          amountOut: '10858266131445158052',
          blockNumber: '532575165',
          reserveBean: '15818065987267',
          reserveWsteth: '1272783571819310613442',
          expiresAt: 1_797_051_959,
        });
      }
    );
    await expect(client.getQuote(input, 'quote-token')).resolves.toEqual({
      amountOut: 10_858_266_131_445_158_052n,
      expiresAt: 1_797_051_959,
    });
  });

  it.each([
    { amountOut: '0', expiresAt: 2_000_000_000 },
    { amountOut: 123, expiresAt: 2_000_000_000 },
    { amountOut: '1.2', expiresAt: 2_000_000_000 },
    { amountOut: '123' },
  ])('rejects a malformed or empty quote %j', async (response) => {
    const client = new RffApiClient('https://rff.bean.money', async () =>
      Response.json(response)
    );
    await expect(
      client.getQuote(
        {
          tokenIn: WSTETH_ADDRESS,
          tokenOut: BEAN_ADDRESS,
          amountIn: 1_000_000_000_000_000_000n,
        },
        'quote-token'
      )
    ).rejects.toThrow(/invalid/);
  });

  it('loads the public runtime contract configuration', async () => {
    const client = new RffApiClient('https://rff.bean.money', async () =>
      Response.json({
        chainId: 42161,
        safeAddress: '0x1111111111111111111111111111111111111111',
        beanAddress: BEAN_ADDRESS,
        wstethAddress: WSTETH_ADDRESS,
        turnstileSiteKey: 'test-site-key',
      })
    );

    await expect(client.getConfig()).resolves.toEqual({
      chainId: 42161,
      safeAddress: '0x1111111111111111111111111111111111111111',
      beanAddress: BEAN_ADDRESS,
      wstethAddress: WSTETH_ADDRESS,
      turnstileSiteKey: 'test-site-key',
    });
  });

  it('fails closed when the service points the UI at the wrong chain or tokens', async () => {
    const wrongChain = new RffApiClient('https://rff.bean.money', async () =>
      Response.json({
        chainId: 1,
        safeAddress: '0x1111111111111111111111111111111111111111',
        beanAddress: BEAN_ADDRESS,
        wstethAddress: WSTETH_ADDRESS,
        turnstileSiteKey: 'test-site-key',
      })
    );
    const wrongBean = new RffApiClient('https://rff.bean.money', async () =>
      Response.json({
        chainId: 42161,
        safeAddress: '0x1111111111111111111111111111111111111111',
        beanAddress: '0x2222222222222222222222222222222222222222',
        wstethAddress: WSTETH_ADDRESS,
        turnstileSiteKey: 'test-site-key',
      })
    );

    await expect(wrongChain.getConfig()).rejects.toThrow(
      'RFF service is configured for the wrong chain'
    );
    await expect(wrongBean.getConfig()).rejects.toThrow(
      'RFF service returned an unexpected BEAN address'
    );
  });

  it('creates and verifies a wallet session using the service challenge', async () => {
    const captured: Request[] = [];
    const responses = [
      Response.json({
        challengeId: '0x1234',
        message: 'Beanstalk RFF authentication\nAddress: 0xf39F...',
        expiresAt: 1_800_000_300,
      }),
      Response.json({
        requester: REQUEST.requester,
        expiresAt: 1_800_003_600,
      }),
    ];
    const client = new RffApiClient(
      'https://rff.bean.money',
      async (input, init) => {
        captured.push(new Request(input, init));
        return responses.shift()!;
      }
    );

    const challenge = await client.createSessionChallenge(
      REQUEST.requester,
      'challenge-token'
    );
    await client.verifySession(challenge.challengeId, '0x1234');

    expect(JSON.parse(await captured[0]!.text())).toEqual({
      requester: REQUEST.requester,
      turnstileToken: 'challenge-token',
    });
    expect(JSON.parse(await captured[1]!.text())).toEqual({
      challengeId: '0x1234',
      signature: '0x1234',
    });
  });

  it('reads the wallet attached to the active opaque session', async () => {
    const client = new RffApiClient('https://rff.bean.money', async () =>
      Response.json({ requester: REQUEST.requester.toLowerCase() })
    );

    await expect(client.getSession()).resolves.toEqual({
      requester: REQUEST.requester.toLowerCase(),
    });
  });

  it('submits decimal-string integers with credentialed browser requests', async () => {
    let captured: Request | undefined;
    const client = new RffApiClient(
      'https://rff.bean.money',
      async (input, init) => {
        captured = new Request(input, init);
        return Response.json(
          {
            requestId:
              '0xf4407ae307bc07d1f2ae1bcdd562c29366041352dac7654c5ccbb591b1476b23',
            estimatedAmountIn: '750000',
            created: true,
          },
          { status: 201 }
        );
      }
    );

    const response = await client.createRequest(
      REQUEST,
      '0x1234',
      'request-token'
    );
    const payload = JSON.parse(await captured!.text());

    expect(captured!.url).toBe('https://rff.bean.money/v1/requests');
    expect(captured!.credentials).toBe('include');
    expect(payload.turnstileToken).toBe('request-token');
    expect(payload.request.requestedAmountIn).toBe('1000000');
    expect(payload.request.minAmountOutAtRequestedIn).toBe('300000000000000');
    expect(payload.request.nonce).toBe('12345');
    expect(payload.request.deadline).toBe('2000000000');
    expect(response.estimatedAmountIn).toBe(750_000n);
  });

  it('surfaces the service error and status for an actionable UI message', async () => {
    const client = new RffApiClient('https://rff.bean.money', async () =>
      Response.json({ error: 'Authentication required' }, { status: 401 })
    );

    await expect(client.listRequests()).rejects.toMatchObject({
      name: 'RffApiError',
      message: 'Authentication required',
      status: 401,
    } satisfies Partial<RffApiError>);
  });

  it('parses request records and preserves nullable execution fields', async () => {
    const client = new RffApiClient('https://rff.bean.money', async () =>
      Response.json({
        requests: [
          {
            id: '0xf4407ae307bc07d1f2ae1bcdd562c29366041352dac7654c5ccbb591b1476b23',
            ...REQUEST,
            requestedAmountIn: '1000000',
            minAmountOutAtRequestedIn: '300000000000000',
            nonce: '12345',
            deadline: '2000000000',
            signature: '0x1234',
            status: 'OPEN',
            lockedBy: null,
            lockedAt: null,
            safeTxHash: null,
            actualAmountIn: null,
            actualAmountOut: null,
            scaledMinAmountOut: null,
            quoteBlock: null,
            executedTxHash: null,
            createdAt: 1_700_000_000,
            updatedAt: 1_700_000_000,
          },
        ],
      })
    );

    const [request] = await client.listRequests();

    expect(request.requestedAmountIn).toBe(1_000_000n);
    expect(request.actualAmountIn).toBeNull();
    expect(request.deadline).toBe(2_000_000_000n);
    expect(request.status).toBe('OPEN');
  });

  it('submits a signed cancellation deadline as a decimal string', async () => {
    let captured: Request | undefined;
    const client = new RffApiClient(
      'https://rff.bean.money',
      async (input, init) => {
        captured = new Request(input, init);
        return Response.json({ requestId: '0xabc', status: 'CANCELLED' });
      }
    );

    await client.cancelRequest('0xabc', 2_000_000_300n, '0x1234');

    expect(captured!.url).toBe(
      'https://rff.bean.money/v1/requests/0xabc/cancel'
    );
    expect(JSON.parse(await captured!.text())).toEqual({
      deadline: '2000000300',
      signature: '0x1234',
    });
  });
});
