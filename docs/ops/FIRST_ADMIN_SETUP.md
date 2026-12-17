# Setting up an insurer's first administrator

For the operator (NahaLabs). Creating an organisation on an insurer service needs a setup code, so
nobody on the internet can create an organisation on your server.

## Hand over the code (once per insurer)

1. Render, service `claimtrace-insurer`, **Environment**: reveal `CLAIMTRACE_SIGNUP_CODE` (Render
   generated it). It is at least 16 characters; shorter or missing means sign-up is closed.
2. Give the code only to the insurer's named first administrator, by a different channel from the
   address (for example: address by email, code by phone or in person).
3. They open the address, choose the **Sign up** tab, fill in their details, paste the code into
   **Setup code from NahaLabs** and press **Create organisation account**. A wrong code is refused
   ("That setup code is not right. ... Nothing was created.").
4. They become the administrator of their own organisation and add their team under **Settings**.
   Team members never need the code.

## Close sign-up again

As soon as the first administrator is in: delete `CLAIMTRACE_SIGNUP_CODE` in **Environment** (Render
redeploys; a few seconds of downtime). Sign-up then answers "New organisations are set up by NahaLabs on this server" for everyone. Existing users and
organisations are not affected.

## Next insurer

Set `CLAIMTRACE_SIGNUP_CODE` to a new random value of 24 characters or more (for example
`openssl rand -base64 24`), hand it over as above, then delete it again. Never reuse a code.

## Check

`node scripts/post-deploy-check.mjs https://<address>` includes "sign-up refused without the setup
code". It must always pass.
