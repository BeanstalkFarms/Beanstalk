import { defineConfig, splitVendorChunkPlugin } from 'vite';
import { execSync } from 'node:child_process';
import path from 'path';
import { createHtmlPlugin } from 'vite-plugin-html';
import react from '@vitejs/plugin-react';
import strip from '@rollup/plugin-strip';
import analyze from 'rollup-plugin-analyzer';
import removeHTMLAttributes from 'vite-plugin-react-remove-attributes';

const RFF_STAGING_ORIGIN = 'https://rff-staging.bean.money';
const RFF_UI_ORIGIN = 'https://app.bean.money';

type CSPData = {
  'default-src': string[];
  'connect-src': string[];
  'style-src': string[];
  'script-src': string[];
  'img-src': string[];
  'frame-src': string[];
  'base-uri': string[];
  'form-action': string[];
};

type AppVersion = {
  buildId: string;
  commit: string;
  branch: string;
  context: string;
  builtAt: string;
};

function buildCSP(data: CSPData) {
  return Object.keys(data)
    .map((key) => `${key} ${data[key].join(' ')}`)
    .join(';');
}

const getGitCommit = () => {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
};

const getAppVersion = (): AppVersion => {
  const builtAt = new Date().toISOString();
  const commit =
    process.env.COMMIT_REF ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    getGitCommit();

  return {
    buildId:
      process.env.VITE_APP_BUILD_ID ||
      process.env.DEPLOY_ID ||
      `${commit}-${builtAt}`,
    commit,
    branch:
      process.env.BRANCH ||
      process.env.VERCEL_GIT_COMMIT_REF ||
      process.env.GITHUB_REF_NAME ||
      '',
    context: process.env.CONTEXT || process.env.VITE_NETLIFY_CONTEXT || '',
    builtAt,
  };
};

const CSP = buildCSP({
  'default-src': ["'self'"],
  'connect-src': [
    "'self'",
    '*.alchemyapi.io', // Alchemy RPC
    '*.alchemy.com', // Alchemy RPC
    'https://cloudflare-eth.com', // Cloudflare RPC
    '*.infura.io', // Infura RPC
    '*.bean.money', // Beanstalk APIs
    '*.snapshot.org', // Snapshot GraphQL API
    'https://api.thegraph.com/subgraphs/name/snapshot-labs/snapshot', // Snapshot Labs GraphQL API
    'wss://*.walletconnect.org',
    'wss://*.bridge.walletconnect.org',
    'wss://relay.walletconnect.com', // WalletConnect v2
    '*.walletconnect.com', // WalletConnect v2
    'wss://*.walletlink.org',
    '*.coinbase.com', // Wallet: Coinbase
    '*.google-analytics.com',
    '*.doubleclick.net',
    'https://gateway-arbitrum.network.thegraph.com', // Decentralized subgraph
    '*.0x.org', // 0x API
    '*.tenderly.co', // Tenderly API
  ],
  'style-src': [
    "'self'",
    "'unsafe-inline'", // Required for Emotion
  ],
  'script-src': [
    'https://challenges.cloudflare.com', // RFF wallet verification
    "'self'",
    '*.google-analytics.com',
    '*.googletagmanager.com',
    "'sha256-D0XQFeW9gcWWp4NGlqN0xpmiObsjqCewnVFeAsys7qM='", // GA inline script
  ],
  'img-src': [
    "'self'",
    '*.githubusercontent.com', // Github imgaes included in gov proposals
    'https://*.arweave.net', // Arweave images included in gov proposals
    'https://arweave.net', // Arweave images included in gov proposals
    '*.walletconnect.com', // WalletConnect wallet viewer
    'data:', // Wallet connectors use data-uri QR codes
    'https://ipfs.io/', // BeaNFT images
    'https://cf-ipfs.com/', // Gov proposal images,
    'https://*.ipfs.cf-ipfs.com/',
  ],
  'frame-src': [
    'https://challenges.cloudflare.com', // RFF wallet verification
    'https://verify.walletconnect.com/',
    'https://verify.walletconnect.org',
  ], // for walletconnect
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
});

export default defineConfig(({ command }) => {
  const appVersion = getAppVersion();

  return {
    define: {
      __BEANSTALK_APP_VERSION__: JSON.stringify(appVersion),
    },
    test: {
      globals: true,
    },
    server: {
      hmr: {
        overlay: true,
      },
      proxy: {
        '/rff-api': {
          target: RFF_STAGING_ORIGIN,
          changeOrigin: true,
          rewrite: (requestPath) => requestPath.replace(/^\/rff-api/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyRequest) => {
              proxyRequest.setHeader('Origin', RFF_UI_ORIGIN);
            });
            proxy.on('proxyRes', (proxyResponse) => {
              const cookies = proxyResponse.headers['set-cookie'];
              if (cookies) {
                proxyResponse.headers['set-cookie'] = cookies.map((cookie) =>
                  cookie.replace('Path=/v1', 'Path=/rff-api/v1')
                );
              }
            });
          },
        },
      },
    },
    plugins: [
      react({
        // This definition ensures that the `css` prop from Emotion
        // works at build time. The one in tsconfig.json ensures that
        // the IDE doesn't throw errors when using the prop.
        jsxImportSource: '@emotion/react',
        babel: {
          compact: false,
        },
      }),
      {
        name: 'app-version',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: `${JSON.stringify(appVersion)}\n`,
          });
        },
      },
      createHtmlPlugin({
        minify: true,
        inject: {
          data: {
            csp:
              process.env.NODE_ENV === 'production' && !process.env.DISABLE_CSP
                ? `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`
                : '',
          },
        },
      }),
      splitVendorChunkPlugin(),
      process.env.NODE_ENV === 'production' && analyze({ limit: 10 }),
      process.env.NODE_ENV === 'production' &&
        // There is a bug with this plugin's ESM imports, need to get the function off of .default
        // @ts-ignore
        removeHTMLAttributes.default({
          include: ['**/*.tsx', '**/*.jsx'],
          attributes: ['data-cy'],
          exclude: 'node_modules',
        }),
    ],
    resolve: {
      alias: [
        {
          find: '~',
          replacement: path.resolve(__dirname, 'src'),
        },
      ],
    },
    build: {
      sourcemap: command === 'serve',
      reportCompressedSize: true,
      rollupOptions: {
        plugins: [
          // @ts-ignore
          strip({
            functions: ['console.debug'],
            include: '**/*.(ts|tsx)',
          }),
        ],
      },
    },
  };
});
