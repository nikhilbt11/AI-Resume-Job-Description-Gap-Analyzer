# Deploy Resume Gap

## 1. Prepare MongoDB Atlas and Razorpay Test Mode

1. Create an Atlas database and a database user with read/write access to it. Copy the Node.js connection URI with the database name included.
2. Add the Railway service’s outbound IP addresses to the Atlas project IP access list. Use Railway Static Outbound IPs where available or an approved private network path. For local testing, add your workstation’s public IP separately. [Atlas IP access lists](https://www.mongodb.com/docs/atlas/security/ip-access-list/) · [Railway outbound IPs](https://docs.railway.com/networking/static-outbound-ips)
3. In the Razorpay dashboard, generate Test Mode API credentials and enable automatic capture. Generate a separate webhook secret for the endpoint setup. [Razorpay web integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)

## 2. Deploy the API to Railway

1. Create a service from the Git repository. Set the root directory to `/backend`. The backend contracts are included in this directory.
2. Use Node.js 22.3 or newer. Set the build command to `npm ci --include=dev && npm run build` and the start command to `npm start`.
3. Configure the variables below. Let Railway supply `PORT`.

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `FRONTEND_URL` | Exact Vercel origin, including `https://` |
   | `MONGODB_URI` | Atlas connection URI |
   | `JWT_SECRET` | Random secret of at least 32 bytes |
   | `GEMINI_API_KEY` | Server-side Gemini API key |
   | `RAZORPAY_KEY_ID` | Razorpay key ID for the current mode |
   | `RAZORPAY_KEY_SECRET` | Matching Razorpay API secret |
   | `RAZORPAY_WEBHOOK_SECRET` | Secret configured for this webhook |
   | `DEV_BYPASS_LIMIT` | `false` |
   | `TRUST_PROXY_HOPS` | `1` for a single trusted ingress hop that sets the forwarded client IP. Match the actual proxy path and keep `0` for direct local access. |

4. Generate the public Railway domain and set the healthcheck path to `/api/health`. Keep one API replica while the guest allowance, transient analysis registry, and IP limiters are process-local. [Railway monorepo setup](https://docs.railway.com/deployments/monorepo) · [Railway edge networking](https://docs.railway.com/networking/edge-networking)

## 3. Deploy the frontend to Vercel

1. Import the same repository. Select the Next.js preset and set the root directory to `frontend`.
2. Enable **Include source files outside of the Root Directory in the Build Step** for the shared contracts. Use Node.js 22.x, install with `npm ci`, and build with `npm run build`. Vercel manages startup. To run a production build locally, use `npm start` from `/frontend`. [Vercel monorepo settings](https://vercel.com/docs/monorepos/monorepo-faq)
3. Set `NEXT_PUBLIC_API_URL` to the public Railway origin and `NEXT_PUBLIC_SITE_URL` to the production Vercel origin used for canonical URLs and the sitemap. Deploy, set `FRONTEND_URL` on Railway to the final Vercel origin, and redeploy the API. Keep Razorpay secrets and other server credentials on Railway.
4. Configure the Google OAuth web client with `http://localhost:3000/login/callback` for local development and `https://<vercel-domain>/login/callback` for production. Set `GOOGLE_CLIENT_SECRET` and the matching `GOOGLE_REDIRECT_URI` on the API.
4. Verify `/privacy-policy`, `/terms`, and `/refund-policy` on the public frontend without signing in, then check `/sitemap.xml` and `/robots.txt` against the production domain. Set `NEXT_PUBLIC_SUPPORT_EMAIL` if the public support inbox changes.

## 4. Configure the webhook and verify the release

Google Sign-In is the account authentication method. Create a Google OAuth client of type **Web application**. Add the exact frontend origins (for example, `http://localhost:3000` and the production Vercel origin) under **Authorized JavaScript origins**. Set the same client ID as `GOOGLE_CLIENT_ID` on Railway and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` on Vercel. Redeploy both services after changing these values. [Google Identity Services setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

1. In Razorpay Test Mode, add `https://<railway-domain>/api/payments/webhook`. Choose `payment.captured`, enter the same secret stored as `RAZORPAY_WEBHOOK_SECRET`, and enable the endpoint. [Razorpay webhook validation and testing](https://razorpay.com/docs/webhooks/validate-test/)
2. From the deployed site, verify guest eligibility, registration, scan credit debits, reopening a saved scan, and both exports. On a small screen, check the workspace, diff, and pricing dialog.
3. Buy a Test Mode pack. Confirm the navbar and Billing History update. Redeliver the capture event and check that the balance stays the same. Test a dismissed checkout and a captured payment with the application tab closed.
4. Before accepting payments, configure the Live Mode credentials and event endpoint for the production environment. Review who can access billing history and the chosen retention and backup policy.

PDF files and guest analyses are processed in memory. Signed-in scan content remains in private history until the user deletes it. Billing records and debit or grant receipts are retained to support payment reconciliation and prevent duplicate wallet changes.

For a local payment regression test, set `PAYMENT_TEST_MONGO_URI=mongodb://127.0.0.1:27017` and run `npm run test:payments` from `/backend`. The test uses an isolated database and a simulated Razorpay API.
