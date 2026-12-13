// Every page is rendered per request (it depends on who is signed in), so no
// incremental cache is needed.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});
