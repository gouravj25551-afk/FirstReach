import { loadEnv } from './config/env.js';
import { createServer } from './server.js';

const env = loadEnv();
const app = createServer();

app.listen(env.PORT, () => {
  console.log(`niche-outreach listening on http://localhost:${env.PORT}`);
});
