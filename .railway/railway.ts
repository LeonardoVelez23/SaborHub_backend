import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "logrod_backend";
export default defineRailway(() => {
  const logrod_backend = service("logrod_backend", {
    source: github("LeonardoVelez23/SaborHub_backend", { branch: "develop", checkSuites: false, upstreamUrl: "https://github.com/LeonardoVelez23/logrod_backend" }),
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    start: "npm start",
    healthcheck: "/api/v1/health",
    healthcheckTimeout: 60,
    replicas: { "sfo": 1 },
    deploy: { sleepApplication: true },
    networking: { privateNetworkEndpoint: "logrodbackend" },
  });

  return project("resstaurant", {
    variables: { managed: false },
    resources: [logrod_backend],
  });
});
