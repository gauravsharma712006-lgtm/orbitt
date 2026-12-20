<div align="center">
  <img src="frontend/public/orbit.svg" width="64" alt="Orbitt logo" />
  <h1>Orbitt</h1>
  <p>A public social feed for sharing photos, short posts, and conversations.</p>
  <p><a href="#run-locally">Quick start</a> · <a href="#tests">Tests</a> · <a href="docs/learning-notes.md">Learning notes</a></p>
</div>

Built for the **3W Full Stack Internship assignment**, Orbitt takes visual inspiration from TaskPlanet’s Social page. The React client uses custom CSS, with a sidebar on desktop and bottom navigation on mobile.

## What you can do

- Browse the public feed, open comment threads, and see who liked a post without signing in.
- Sign up with a username, email and password. Log in to publish text, one image, or both.
- Preview a photo before uploading. Posts support 2,000 characters and JPEG, PNG or WebP files up to 5 MiB.
- Like, unlike and comment with immediate feedback. Failed updates restore the previous state.
- Delete your own posts and comments. Removing a photo post also removes its S3 object.
- Switch themes, search loaded posts and sort them by likes or comments.

## Architecture

| Layer | Implementation |
| --- | --- |
| [Frontend](frontend/) | React, Vite, Fetch, Lucide icons and custom CSS |
| [Backend](backend/) | Node.js, Express, Mongoose, bcrypt and JWT cookies |
| Database | MongoDB Atlas with exactly two collections, `users` and `posts` |
| Media | Multer, multer-s3 and AWS SDK v3 with a private S3 bucket |

**Feed pagination.** The [feed controller](backend/controllers/feed.controller.js) orders posts by creation time and ID. It reads one extra row to detect another page. The [React hook](frontend/src/hooks/useFeed.js) requests that page as the reader approaches the end.

**Interactions.** Each post embeds its likes and comments with user IDs and usernames. A conditional update prevents duplicate likes. The API returns counts in the feed and loads full lists on demand. Embedding keeps the assignment within two collections, though very large threads would eventually need a different data model.

## Run locally

Use Node.js 24, npm and MongoDB. A private AWS S3 bucket is needed for photo posts. Text-only development works without AWS.

### 1. Start the API

```sh
git clone https://github.com/gauravsharma712006-lgtm/orbitt.git
cd orbitt/backend
npm ci
```

Copy [backend/.env.example](backend/.env.example) to `backend/.env` and configure the values below. Keep the file private.

| Variable | Local setting |
| --- | --- |
| `MONGODB_URI` | Atlas connection string with a database name, or `mongodb://127.0.0.1:27017/orbitt` |
| `JWT_SECRET` | Random secret of at least 32 characters |
| `PORT` | `5000` matches the Vite proxy |
| `NODE_ENV` | `development` locally, `production` on Render |
| `AWS_REGION`, `AWS_S3_BUCKET` | Region and private bucket name for images |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Backend only. An AWS profile or role also works. |

Generate a local secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. For S3, grant read, write and delete permissions only under `posts/*`. See the [example IAM policy](docs/learning-notes.md#aws-setup-for-post-images).

Run `npm run dev` in the backend directory. Check [the health endpoint](http://localhost:5000/api/health) for `{"status":"ok"}`.

### 2. Start the client

In a second terminal from the repository root, run

```sh
cd frontend
npm ci
npm run dev
```

Open the URL printed by Vite. The development server forwards `/api` to Express. The browser sends the HTTP-only session cookie automatically.

### 3. Try the main flow

Create a post with one account. Open a private browser window, sign in with a second account, and like and comment on the post. Refresh the original feed to check persistence and confirm each user can delete only their own content.

## Tests

| Directory | Command | Coverage |
| --- | --- | --- |
| backend | `npm test` | Models, authentication, request validation and uploads with simulated storage |
| backend | `npm run test:feed` | API integration with a temporary MongoDB instance, including concurrent likes, pagination and ownership |
| frontend | `npm run build` | Production build |

The integration runner may download a MongoDB binary on first use. Neither command in the backend table needs Atlas or AWS credentials. The optional [live checks](docs/learning-notes.md#step-12--verify-the-backend-against-atlas-and-s3) use real cloud resources and can incur charges.

## Deployment

The intended hosts are Vercel for `frontend/`, Render for `backend/`, and MongoDB Atlas. Render uses `npm ci --omit=dev` and `npm start`. Set production credentials in Render and configure a same-origin `/api` rewrite to the deployed backend before publishing the Vercel build. The local Vite proxy applies only during development.

## Further reading

The [step-by-step learning notes](docs/learning-notes.md) cover the schema, routes, React components, trade-offs and verification. The current implementation filters and sorts loaded pages locally. New activity from other users appears on refresh.
