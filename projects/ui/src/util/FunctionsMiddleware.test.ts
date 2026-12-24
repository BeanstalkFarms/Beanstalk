import middy from 'middy';
import { Event } from '@netlify/functions/dist/function/event';
import { Response } from '@netlify/functions/dist/function/response';
import { cors, rateLimit } from '~/functions/middleware';

// This file is not in src/functions because Netlify deploys each file there.

const makeHandler = (handler: (event: Event) => Promise<Response>) =>
  // Same order as l2migration and silov3
  middy(handler)
    .use(rateLimit(2))
    .use(cors({ origin: '*' }) as any);

const call = (handler: ReturnType<typeof makeHandler>, ip: string) =>
  new Promise<any>((resolve, reject) => {
    const event = { httpMethod: 'GET', headers: { 'client-ip': ip } };
    handler(event as any, {} as any, (err, response) =>
      err ? reject(err) : resolve(response)
    );
  });

describe('rateLimit', () => {
  it('returns a 429 after the limit', async () => {
    const handler = makeHandler(async () => ({ statusCode: 200, body: 'ok' }));
    expect((await call(handler, '1.1.1.1')).statusCode).toBe(200);
    expect((await call(handler, '1.1.1.1')).statusCode).toBe(200);
    const response = await call(handler, '1.1.1.1');
    expect(response.statusCode).toBe(429);
    expect(response.headers['Access-Control-Allow-Origin']).toBe('*');
    expect((await call(handler, '2.2.2.2')).statusCode).toBe(200);
  });

  it('returns a 500 when the handler fails', async () => {
    const handler = makeHandler(async () => {
      throw new Error('failed');
    });
    expect((await call(handler, '3.3.3.3')).statusCode).toBe(500);
  });
});
