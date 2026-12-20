# Mini Social Post App

## Step 1 — Run the backend

Use Node.js 24. From the project root, run these commands in PowerShell.

```powershell
cd backend
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set `MONGODB_URI` in `backend/.env` to your MongoDB Atlas connection string. Include the database name before the query string, for example `/social?retryWrites=true`. Keep credentials out of Git.

Set `JWT_SECRET` in the same file. For a fresh setup, generate a random value with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep it private and use a separate value on Render.

Run `npm run dev`. Once MongoDB connects, open [the health endpoint](http://localhost:5000/api/health). Expect `{"status":"ok"}`. This checks HTTP responsiveness. It does not query MongoDB.

## Why these files?

- `backend/app.js` defines Express routes and parses JSON. Exporting the app lets us test routes independently.
- `backend/config/db.js` connects Mongoose once at startup so requests share the connection pool.
- `backend/server.js` waits for MongoDB before listening so requests cannot arrive before the database is ready.
- `frontend/` is reserved for the React client, which will deploy separately.

Node 24 loads environment variables and watches files during development. Production uses `npm start` without the watcher.

The planned collections are `users` and `posts`. Likes and comments will live inside posts. This setup step creates no collections.

## Step 2 — Model users and posts

- `users` has unique indexes on username and email. Usernames stay fixed because likes and comments store a copy for display.
- `posts` references the author by ID. Each post needs text, an S3 image key, or both. We cap posts at 2,000 characters and comments at 500.
- Likes and comments are embedded schemas, so they need no extra collections. A user ID identifies a like. Comments have individual IDs because one person can comment several times.
- The feed index sorts by creation time and then ID to keep pagination stable when timestamps match.

Run `npm test` from `backend/` to check document validation offline. MongoDB enforces unique indexes, so duplicate signup tests need a running database.

## Step 3 — Signup and password hashing

Send JSON to `POST /api/auth/signup` with `username`, `email` and `password`.

1. The auth router sends the request to `signup` in `backend/controllers/auth.controller.js`. The controller accepts only these three fields. Mongoose trims and lowercases the username and email before validation.
2. We require at least 8 password characters and preserve spaces. We reject inputs above 72 UTF-8 bytes because [bcrypt ignores bytes beyond that limit](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#input-limits-of-bcrypt).
3. `await bcrypt.hash(password, 12)` generates a random salt and hashes asynchronously. The cost factor 12 controls the work per guess. The resulting string includes the salt and cost, so login can use `bcrypt.compare` without storing the original password.
4. The controller replaces the password with the hash before saving. MongoDB's unique indexes prevent duplicate registrations even when requests arrive together. The server waits for those indexes at startup.
5. Success returns HTTP 201 with a message, user ID and username. We select the response fields explicitly because `select: false` applies to queries and the newly saved document still contains the hash. Login is a separate step.

Invalid input returns 400. A duplicate username or email returns 409. Run `npm test` in `backend/` to exercise the HTTP route and bcrypt with a simulated save. Verify persistence and duplicate rejection against Atlas once connected.

## Step 4 — Login and sessions

1. **POST /api/auth/login** takes JSON with `email` and `password`. The controller requests the hidden hash with `.select("+password")`. `bcrypt.compare` uses the salt and cost in that hash to check the submitted password. Both an unknown email and a wrong password return the same 401 message.
2. **Issue a cookie.** The server signs a JWT with HS256 and `JWT_SECRET`. Its readable payload contains the user ID (`sub`), issue time and one-hour expiry. The signature lets the server detect changes. Only public user fields go into the JSON response.
3. **GET /api/auth/me** restores the session after refresh. The browser sends the cookie automatically on matching same-origin requests. `cookie-parser` reads it, then `protect` verifies the signature and expiry, loads the current account and sets `req.user`. No session collection is needed.
4. **POST /api/auth/logout** takes an empty JSON object `{}` and returns 204. Clearing the cookie signs this browser out. A copied JWT remains valid until expiry unless the account is removed or the signing key changes.

Use relative `/api` URLs through the planned Vite proxy and Vercel rewrite. Set `NODE_ENV=production` on Render for HTTPS-only cookies. [HttpOnly](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) blocks JavaScript from reading the cookie. SameSite=Lax and JSON-only auth POSTs limit cross-site requests. Keep the signing key on the backend.

The HTTP tests use real bcrypt and JWT operations with simulated user lookups. They check cookie headers, invalid credentials, expired and modified tokens, and missing accounts. Browser cookie handling and Atlas still need an integration test.

## Step 5 — Configure post images

1. Set AWS_REGION and AWS_S3_BUCKET in backend/.env for a private bucket. Keep Block Public Access on and [ACLs disabled](https://docs.aws.amazon.com/AmazonS3/latest/userguide/about-object-ownership.html). The SDK can use a local AWS profile. Otherwise configure AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY only on the backend, plus AWS_SESSION_TOKEN for temporary credentials.
2. Limit the app's S3 permissions to PutObject, GetObject and DeleteObject under posts/* in that bucket. DeleteObject lets Multer clean up a rejected upload.
3. Multer parses multipart form data with one optional image field and one content field. Text-only posts skip S3. The upload limit is 5 MiB. We check JPEG, PNG and WebP headers against the declared type. This catches common mismatches without fully decoding the image.
4. multer-s3 streams the upload through the SDK without writing a local file. A random UUID prevents filename collisions. The post controller will save req.file.key in MongoDB so a temporary download URL can expire without breaking the stored reference.

Tests replace S3 network calls and verify the outgoing bytes, rejection paths and cleanup. Real bucket access still needs testing.

## Step 6 — Create a post

After login, send `POST /api/posts` through the same origin. For text only, send JSON such as `{"content":"Hello!"}`. For an image, use FormData and let the browser set the multipart boundary.

```js
const form = new FormData();
form.append("image", file);
if (caption) form.append("content", caption);
const response = await fetch("/api/posts", { method: "POST", body: form });
const result = await response.json();
```

1. `protect` checks the session before any upload. The server takes the author from `req.user._id` so clients cannot impersonate another user.
2. The route checks the request type and rejects cross-origin browser requests identified by Fetch Metadata. Multer processes the optional image.
3. `createPost` accepts only the text and the uploaded file's key. Calling `post.save()` runs the schema rules before inserting. Blank text requires an image. Text is limited to 2,000 characters.
4. Success returns 201 with `{ post }`. The image field contains an S3 key. The feed will handle display URLs. If validation or saving fails after upload, the controller attempts to delete that object because MongoDB cannot roll back an S3 upload.

Run `npm test` in `backend/`. The route tests exercise Express, JWT verification, Multer and Mongoose validation with simulated MongoDB and S3 calls.

## Step 7 — Public feed

Call `GET /api/posts?limit=10`. The default is 10 posts and the maximum is 30. Guests can read the feed. A valid session lets the backend calculate `isLiked` for the current user. Missing or expired cookies give a guest view.

### How aggregation builds a page

Each stage transforms the previous stage's output. MongoDB does the counting and author lookup in one pipeline.

| Stage | Purpose |
| --- | --- |
| $match | Select posts older than the cursor, or all posts on the first request. |
| $sort | Order by createdAt and then _id, both descending, matching the compound index. |
| $limit | Read one extra row to detect another page before doing author lookups. |
| $project | Use $size for counts and $in for the viewer's like. Omit the interaction arrays. |
| $lookup + $unwind | Join users by author ID and return one public author object or null. |

The API returns `{ posts, nextCursor, hasMore }`. Image and avatar keys become signed URLs valid for up to 15 minutes. Refetch the feed to renew them. The response uses private, no-store because likes depend on the viewer.

### Why a cursor works for scrolling

Suppose the feed is D, C, B, A. The first page returns D and C. If E arrives, skipping two rows would now return C again. Instead, the cursor identifies C by its timestamp and ID. We ask for older timestamps or the same timestamp with a smaller ID. The next page still returns B and A.

For the next request, pass the returned cursor unchanged as a query parameter. Stop when nextCursor is null. The cursor always comes from the last displayed post, never the extra row.

```js
const query = new URLSearchParams({ limit: "10" });
if (nextCursor) query.set("cursor", nextCursor);
const response = await fetch("/api/posts?" + query);
const page = await response.json();
```

Run `npm run test:feed` in backend for integration tests with a temporary local MongoDB instance. The first run may download a MongoDB binary (about 600 MB on Windows). Test credentials sign URLs locally without contacting S3. Run `npm test` separately for the other backend tests.

## Step 8 — Like and unlike

Both endpoints require a session cookie and no request body. The server gets the user ID and username from the verified account.

| Request | Effect |
| --- | --- |
| PUT /api/posts/:id/like | Add my like if absent |
| DELETE /api/posts/:id/like | Remove my like if present |

### How the atomic update prevents duplicates

Two requests could both read a post before either adds a like. To avoid that race, MongoDB checks the condition and updates the same document in one atomic write.

```js
await Post.updateOne(
    { _id: postId, "likes.user": { $ne: userId } },
    { $push: { likes: { user: userId, username } } }
);
```

1. The filter matches only if no entry contains this user ID. After the first write, the filter no longer matches for that user. The filter prevents duplicates. $push alone would allow them.
2. Unlike uses $pull to remove entries matching the signed-in user's ID. Retrying either request leaves the same intended state. This property is called idempotence.
3. A separate read returns the current state, for example `{"isLiked":true,"likesCount":3}`. It distinguishes a retry from a missing post without sending the full likes array. Only the write is atomic. The count can include changes made between the write and the read.

Missing login returns 401, malformed IDs return 400 and missing posts return 404. Run `npm run test:feed` in backend to check that ten concurrent likes from one account create one entry and repeated unlikes preserve another account's like.

## Step 9 — Comments

Comments are embedded in each post. Each has its own ID because one person can comment multiple times.

1. **Add** with `POST /api/posts/:id/comments` and JSON `{"text":"Great photo!"}`. The server trims the text, checks the 1–500 character limit and takes the user ID and username from the verified session. MongoDB appends the comment with `$push`. Returning the updated document with `$slice: -1` gives us the saved comment, including its ID and timestamp, in the same operation. The API returns 201 with `{ comment }`.
2. **Read** with `GET /api/posts/:id/comments`. Anyone can retrieve the full thread in insertion order. Selecting only the comments keeps likes and post content out of the response. The API returns `{ comments, commentsCount }`. The feed loads just the count until the reader opens the thread.
3. **Delete** with `DELETE /api/posts/:id/comments/:commentId`. The server uses `$elemMatch` to require the target ID and signed-in user's ID on the same comment. It uses both fields again in `$pull` to remove that comment in one atomic write. Success returns 204 with no body.

If Sam and Lee both comment, checking the two IDs separately could match Sam's comment ID and Lee's user ID on different entries. Matching one entry prevents that mistake. Even the post owner gets 403 when attempting to delete another person's comment.

Invalid input returns 400, unsigned writes return 401 and missing posts or comments return 404. Run `npm run test:feed` in backend to verify ownership, spoofed identity handling, public reads and feed counts after deletion.

## Step 10 — View likes

Anyone can call `GET /api/posts/:id/likes`. The feed shows a count, so the frontend only needs to fetch this list when someone opens it.

1. Validate the post ID. A malformed ID returns 400. A valid ID with no matching post returns 404.
2. Read the post with `Post.findById(id).select("likes.username -_id").lean()`. Each like already contains the username, so one query is enough. Selecting just that field keeps user IDs, post content and comments out of the response.
3. Use `post.likes.map(like => like.username)` to turn the embedded objects into strings. The array length gives the count from the same read.

Example response after two likes is `{"usernames":["sam","lee"],"likesCount":2}`. An existing post with no likes returns 200 with an empty array and zero. The list is unpaginated for this small app.

Run `npm run test:feed` in backend to check guest access, repeated likes, unlikes and invalid or missing posts.

### AWS setup for post images

1. Create a general purpose S3 bucket in the intended backend region. Keep Block Public Access enabled, ACLs disabled and default encryption on. A new unversioned bucket keeps deletion simple. Versioned buckets can retain old image versions after a delete.
2. Give a dedicated backend identity the policy below, replacing BUCKET_NAME with the actual name. This is an identity policy for IAM. It grants access only to post images.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
    "Resource": "arn:aws:s3:::BUCKET_NAME/posts/*"
  }]
}
```

3. Prefer temporary credentials via an AWS profile or role where available. If the deployment needs an access key, use the dedicated identity. Never use root keys. Set AWS_REGION and AWS_S3_BUCKET and configure credentials privately as described in Step 5. Keep secrets out of screenshots, chat, React and Git.
4. Verify with a disposable post image under posts/ before relying on live uploads or cleanup. S3 usage may incur charges.

## Step 11 — Verify S3 and delete a post

From backend, run `node --env-file=.env scripts/check-s3.js` only when you want a live AWS check. It uploads a temporary PNG under a unique posts/ key, downloads it through a signed URL and compares the bytes. The finally block requests deletion even if the download fails. A second read should return 404 or 403. Without bucket listing permission, S3 can return 403 for a missing object. The script prints the test key for recovery and keeps credentials and URLs out of logs.

### DELETE /api/posts/:id

1. The session middleware identifies the caller. The controller validates the ID and reads only the author and image key. It compares ObjectIds with `.equals()` before touching S3. A guest gets 401, a malformed ID gets 400, a missing post gets 404 and another user gets 403.
2. Text posts skip AWS. For an image, the server sends DeleteObjectCommand using the key from MongoDB. The caller cannot supply an arbitrary key. If S3 fails, the API returns 502 and keeps the post for retry.
3. MongoDB deletes the document using both post ID and author ID. Embedded likes and comments disappear with it. Success returns 204 with no body. Remove the card from React on success without parsing JSON.

S3 and MongoDB cannot share an atomic transaction. If MongoDB fails after S3 succeeds, a post can temporarily reference a missing image. Retry deletion to finish cleanup. This assumes the configured unversioned bucket.

Run `npm run test:feed` for route tests using local MongoDB and simulated S3 responses. They check ownership, text-only posts, stored image keys and recovery from S3 failure.

## Step 12 — Verify the backend against Atlas and S3

From backend, run `node --env-file=.env scripts/check-atlas.js` for an opt-in live check. This uses real cloud services and can incur charges. It requires permission to create and drop a temporary database. The script overrides the URI database name only in its own process and starts Express on a temporary loopback port. It never prints credentials or signed URLs.

1. **Database and authentication.** Check that only users and posts exist. Create two temporary accounts, verify hashed passwords, duplicate rejection, invalid login, successful login and session restoration. This exercises real indexes and cookies over HTTP.
2. **Posts and storage.** Reject anonymous and empty submissions. Publish text, image and combined posts. Page through the public feed and compare both signed downloads byte for byte with the uploaded PNG.
3. **Interactions.** Issue three concurrent likes from one account, check that its username appears once, add a comment and verify personalized feed counts. Check that the post owner cannot delete another user's comment. Remove the comment and unlike.
4. **Ownership and cleanup.** Reject a non-owner delete, delete posts as their owners, verify the signed images are no longer readable and check that logout clears the cookie. Drop only the generated check database and verify no collections remain.

The live run passed. This script sends cookies explicitly. Browser cookie handling through the deployed frontend proxy still needs a separate test. For regular development and deployment, include a database name such as /social in MONGODB_URI to avoid the default test database.

## Step 13 — React, Vite and the Orbitt design system

From the repository root, run the following in PowerShell.

```powershell
cd frontend
npm ci
npm run dev
```

Open the URL Vite prints. Run `npm run build` to verify the production bundle. Vite provides fast development reloads and forwards /api requests to Express on port 5000. The preview uses sample data in React state. Publishing, likes and comments reset on refresh. Only the theme preference persists. Search and sorting apply to the local sample posts.

1. **Entry point.** index.html supplies the root element. src/main.jsx mounts App and imports the locally bundled font and CSS. The client uses JavaScript and plain CSS.
2. **Components.** App owns posts, view, sorting and search so they stay consistent. Composer keeps a local draft and image preview. PostCard receives a post and an update callback through props. Its comment form reads FormData on submit.
3. **Design.** TaskPlanet inspired the dark navy feed, outlined cards, inline composer, filter pills and mobile bottom bar. Orbitt uses an original orbit mark and a violet accent. Navigation moves to the left above 760px to keep the feed readable.

| Shared style | Decision |
| --- | --- |
| Typography | Plus Jakarta Sans Variable, 15px body, 13px metadata, 25–30px page headings |
| Dark palette | #090e1c canvas, #11192b cards, #25314a outlines, #79adff accents |
| Actions | Blue primary buttons, pink liked state, Lucide icons with text or accessible labels |
| Layout | 18px card corners, 20px desktop and 15px mobile card padding |
| Themes | src/styles/theme.css defines shared CSS variables. Changing data-theme swaps the palette without duplicating components. |

The next stage connects real accounts and replaces the preview data with API responses. Keep credentials exclusively in the backend.

## Step 14 — Browser signup and login

Start the backend with npm start in backend and run npm run dev in frontend from a second terminal. Open the Vite URL and choose Create account or Log in. The public feed stays accessible to guests. Account changes are real. The sample posts still reset on refresh or account changes.

1. **Forms.** The #signup and #login pages share src/pages/AuthPage.jsx. One form reads named fields using FormData and disables submission while waiting. Signup forwards the email to login and clears the password by mounting a fresh form.
2. **Requests.** src/api/auth.js sends JSON to the four Express auth endpoints through Vite's /api proxy. It handles server messages, a guest 401 from /me and an empty 204 logout response.
3. **Session.** App.jsx keeps the public user in React state. The browser handles the HTTP-only cookie. On mount, useEffect requests /api/auth/me before rendering account controls. Logout clears the cookie on the server and resets the feed state. Only the theme preference goes into localStorage.
4. **Browser check.** The built preview passed signup, login, refresh, logout and a second refresh against Express and Atlas. The temporary account was removed. Repeat the check on deployment to verify the production proxy and Secure cookie.

## Step 15 — Public feed and infinite scrolling

The live feed replaces the sample data from Steps 13 and 14. Guests can browse posts and open comments. Signed-in users can publish, like, unlike and comment through the backend.

1. **Load the first page.** src/api/posts.js requests GET /api/posts?limit=10. Feed.jsx uses the MongoDB _id as each card's React key. The author, timestamp, image URL and interaction counts come from the API.
2. **Watch the bottom.** src/hooks/useFeed.js uses a ref to mark the end of the list. IntersectionObserver triggers when this marker comes within 300px of the viewport. The Load more button also works manually.
3. **Continue from the last post.** Send nextCursor unchanged through URLSearchParams. The server uses the creation time and ID from Step 7 to find older posts. Append new IDs only. Disconnect the observer during requests and stop when hasMore is false.
4. **Recover gracefully.** Retry keeps existing cards and reuses the failed cursor. AbortController cancels obsolete requests on refresh or account changes. Refresh and successful publishing restart at the newest page.
5. **Keep interactions persistent.** Composer sends the original file through FormData. PostCard fetches comments when expanded and uses confirmed API responses for counts. Search, profile filters and popularity sorting currently apply to loaded posts only.

Browser verification used a temporary local MongoDB database with 23 posts. Scrolling produced 10, 20 and then 23 distinct cards in order with the end message. The Atlas-backed preview separately displayed the empty feed. Run the backend and Vite together as described in Step 14.

## Step 16 — Compose and publish

1. **Validate the draft.** Composer.jsx limits text to 2,000 characters and disables Post for whitespace alone. A photo is enough on its own. Reject empty files, files above 5 MiB and formats outside JPEG, PNG and WebP. The backend checks uploads independently.
2. **Preview locally.** URL.createObjectURL gives the browser a temporary preview. Image.decode checks that it opens before replacing the previous selection. Remove or replace a photo without uploading it. The effect cleanup releases the old preview URL.
3. **Send the file.** Feed.jsx appends the original File and optional trimmed text to FormData. The browser supplies the multipart boundary. Express checks the session, Multer handles S3 and MongoDB stores the object key.
4. **Report the result.** Controls are disabled while checking or posting. On success the composer clears, announces publication and refreshes Latest for a signed image URL. On failure the draft remains available. After a connection interruption, check the feed before retrying to avoid a duplicate.

Live browser checks covered whitespace, a corrupt PNG, an oversized file, preview, publishing feedback and all three post types. Both PNGs rendered after refresh and matched the original bytes in S3. Temporary objects, posts and the test account were removed.

## Step 17 — Optimistic likes and the likes list

1. **Show the predicted result.** PostCard keeps a temporary isLiked and likesCount in React state. The heart and count change immediately. The heart pulses for 340 ms unless the user prefers reduced motion.
2. **Save the change.** Send PUT to like or DELETE to unlike at /api/posts/:id/like. Disable that card's like controls while waiting to avoid overlapping writes. Guests are directed to login.
3. **Confirm or roll back.** On success, update the feed with the server's count because others may have liked the post too. Clear the temporary state in finally. On failure, the previous confirmed values reappear with an error. A 15-second timeout can leave the server outcome uncertain, so refresh to check.
4. **Open the list.** Clicking the count opens LikesDialog and fetches GET /api/posts/:id/likes on demand. Guests can read it too. The dialog handles loading, empty results and retry. Escape or the close button dismisses it.

Browser check with local MongoDB and a two-second delay: a forced 503 restored the count from one to zero. Retrying saved the like and displayed the username. Unlike returned the count to zero and the dialog showed an empty list.

## Step 18 — Comment threads

1. **Open a thread.** CommentThread.jsx loads comments on demand. Each bubble shows an initial, username, text and the server timestamp formatted in the viewer's local time. Guests can read the thread. Signed-in users can submit up to 500 characters.
2. **Show the reply immediately.** Keep the existing array unchanged and render a copy with a temporary reply labeled Sending. The card count increases immediately. A successful POST replaces the temporary reply with the saved ID and timestamp.
3. **Recover from errors.** If submission fails, restore the original array, count and draft. Reopen the thread before retrying after a timeout because the server may have received the request.
4. **Delete your own comment.** Only show the trash button when the signed-in account ID matches the comment author ID. Ask for confirmation, then wait for HTTP 204 before removing the row and updating the count. The backend independently enforces ownership as described in Step 9.

Browser verification used two local MongoDB accounts, a delayed response and a forced 503. The draft and count recovered after failure. Retry saved the reply. Only the viewer's reply had a delete control, and deleting it preserved the other account's comment.

## Step 19 — Delete a post

1. **Show the menu only to the author.** PostCard compares user.id with post.author._id. The API independently checks ownership before touching S3 or MongoDB.
2. **Ask before deleting.** Open the three-dot menu and choose Delete post. A native dialog explains what will be removed and focuses Cancel first. Cancel or Escape closes it without sending a request.
3. **Wait for confirmation.** PostMenu sends DELETE /api/posts/:id. While waiting, the dialog disables repeat submissions. A failed request leaves the card intact and shows an error. After a timeout, refresh to check the outcome.
4. **Update the feed.** After HTTP 204, useFeed filters the deleted ID from the shared posts array. Feed, Liked and My posts all derive from that array. A set of removed IDs prevents older requests from restoring deleted cards.

Browser check with two temporary local accounts verified the owner-only menu, cancellation, a simulated 503, retry and immediate card removal. After reload, only the other account's post remained.

## Step 20 — Responsive UI review

1. **Phones.** Four equal navigation columns keep New post on one line. Extra bottom space protects the last card from the fixed bar. Short screens use a smaller authentication banner so the signup button is easier to reach.
2. **Tablets and desktops.** Above 760px the navigation moves left. A narrower sidebar through 960px leaves more room for posts. Large reaction counts can wrap and long comments stay inside their cards.
3. **Feedback and accessibility.** The initial feed uses a loading placeholder that respects reduced motion. Empty, filtered and failed-image states explain what to do next. Keyboard users can skip to main content. Both authentication pages include a theme switch.
4. **Verification.** Browser viewport checks covered widths from 320 to 1440 CSS pixels, both sides of the navigation breakpoint, portrait and landscape forms, light and dark themes, and synthetic long content. No horizontal page overflow appeared in the final checks. These are simulated viewports. Physical devices and the hosted deployment still need verification.

Repeat the build with npm run build in frontend. Run npm test and npm run test:feed in backend. Search, filters and popularity ordering still operate on loaded pages only.

## Step 21 — Pre-deployment review

1. **Repository hygiene.** Check git status and git check-ignore backend/.env before publishing. The environment file, dependencies, local test data, references, build output and common key files stay out of Git. Keep real credentials in Render environment variables. Never put them in frontend variables.
2. **Dependency review.** Run npm audit in both directories. The test-only MongoDB runner was upgraded to 12.1.0 to resolve driver advisories. Both projects now use Node 24. The integration checks ran with the existing local MongoDB 7.0.24 binary using MONGOMS_SYSTEM_BINARY and MONGOMS_VERSION.
3. **Request handling.** Helmet sets defensive API headers. API responses disable caching. JSON is limited to 32 KiB, usernames to 32 characters and email addresses to 254. The API rejects browser writes marked as cross-origin. Multipart requests must include X-Orbitt-Request with value 1. Keep the frontend and API on one browser origin. Do not enable unrestricted credentialed CORS.
4. **Rate limits.** Signup and login share 20 attempts per IP per 15 minutes. Publishing allows 20 requests per account per 10 minutes. These counters live in one server process and reset on restart. Render uses one trusted proxy hop. Verify client IP handling through the actual Vercel and Render chain before production use. Multiple instances would need a shared limiter.
5. **Hosting checklist.** Set the Render root to backend, install with npm ci --omit=dev and run npm start. Set NODE_ENV=production, MONGODB_URI with a dedicated database name, a new random JWT_SECRET, AWS_REGION, AWS_S3_BUCKET and private AWS credentials. Use /api/health for the HTTP check. Configure frontend as the Vercel root. Preserve the headers in vercel.json and add the /api/:path* rewrite to the real Render URL once available. Vite's local proxy does not configure Vercel.
6. **Verification.** Run npm test and npm run test:feed in backend and npm run build in frontend. The isolated live check in Step 12 also passed after these changes. After deployment, test cookie persistence, logout, image uploads near the size limit, signed image display, and deletion through the public URL.

Remaining limits include header-based image checks on the server and JWTs that remain valid until expiry after browser logout. The automated checks cover known dependency advisories and selected application behavior. They cannot certify that a deployment is secure.
