import { PLATFORM_MODE, SERVER_PORT } from "./config/platforms.js";
import { startAppServer } from "./appServer.js";

startAppServer({ port: SERVER_PORT }).then(() => {
  console.log(`服务已启动：http://127.0.0.1:${SERVER_PORT} (mode=${PLATFORM_MODE})`);
});
