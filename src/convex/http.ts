import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { uploadFile } from "./storageUploads";
import { downloadApk } from "./apkHosting";

const http = httpRouter();

auth.addHttpRoutes(http);

http.route({
  path: "/storage-upload",
  method: "OPTIONS",
  handler: uploadFile,
});

http.route({
  path: "/storage-upload",
  method: "POST",
  handler: uploadFile,
});

http.route({ path: "/apk", method: "GET", handler: downloadApk });

export default http;
