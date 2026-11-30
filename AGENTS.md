# Basic Rules

- Do not create a file per helper. A few related helpers belong in one file. Keep a helper in an existing file when it already has a home. Create a new file when the separation of concern is clear, and put the related helpers in that one file.
- Do not create single use helpers. Do not create too much abstraction. Create a helper if the method has multiple usages or could be meaningfully used in future.
- Keep types in a common file. You can create multiple files for types but all types should be kept centrally.
- Verification via unit tests, e2e tests or evals for each change is important. Consider it done only after typechecks and running tests either by adding new tests, running existing tests or by performing the same via the browser / equivalent as an agent.
- Have doc comments for methods and files focused on the purpose of the method. Don't focus too much on the technical tid bits but rather the purpose of the method.
- Inline comments explaining the change at important points in the method are welcome. However, don't add incremental comments explaining the diff that just happened in that change. Remember, focus is on the overall purpose.
- Prefer existing, maintained components and libraries (AI Elements, shadcn, the AI SDK) over writing our own, and customise them only lightly.

## Signing in

The app is closed until someone is signed in. Google is the button on the sign-in page. Do not run that flow.

With `pnpm dev`, open `/sign-in?dev=1` for the development email and password form. Fill it with `BINDU_DEV_EMAIL` and `BINDU_DEV_PASS`. The app reads `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Do not print any of those values. A production build does not show the email form.

After sign-in, `/` opens the Owner's Places. Open the Account menu to sign out.

## Vercel previews

Push a separate GitHub branch to trigger an automatic Vercel preview. Keep `main` off-limits for direct pushes and use the GitHub integration for deployments.

## Commit messages

- Start the subject with a lowercase prefix such as `feat` or `fix`, followed by a colon and a space.
- Write the subject after the prefix as one imperative line in sentence case, for example `fix: Wait for the Driver to confirm each step`.
- Include a short body on every commit. Leave a blank line after the subject, then explain what changed and why.

## Pull requests

- Describe what changed and how it was tested in simple English bullet points. Leave code blocks out of the description.
- Include screenshots for visible changes when they help reviewers. Use GitHub attachments or stable URLs, embed screenshots as Markdown images, and link to recordings. Verify the media from the published pull request.
