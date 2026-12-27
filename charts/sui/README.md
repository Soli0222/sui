# sui

![Version: 0.10.0](https://img.shields.io/badge/Version-0.10.0-informational?style=flat-square) ![Type: application](https://img.shields.io/badge/Type-application-informational?style=flat-square) ![AppVersion: 2.7.3](https://img.shields.io/badge/AppVersion-2.7.3-informational?style=flat-square)

A Helm chart for the sui asset forecasting application

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| affinity | object | `{}` |  |
| auth.cookieSecure | string | `""` |  |
| auth.mode | string | `"enabled"` |  |
| auth.oidc.allowedEmails | list | `[]` |  |
| auth.oidc.allowedSubjects | list | `[]` |  |
| auth.oidc.clientId | string | `""` |  |
| auth.oidc.clientIdSecret.existingSecret | string | `""` |  |
| auth.oidc.clientIdSecret.existingSecretKey | string | `"clientId"` |  |
| auth.oidc.clientSecret.existingSecret | string | `""` |  |
| auth.oidc.clientSecret.existingSecretKey | string | `"clientSecret"` |  |
| auth.oidc.issuer | string | `""` |  |
| auth.oidc.redirectUri | string | `""` |  |
| config.allowedOrigins | list | `[]` |  |
| config.frontendUrl | string | `""` |  |
| config.logLevel | string | `""` |  |
| config.staticDir | string | `"/app/frontend-dist"` |  |
| config.timeZone | string | `"Asia/Tokyo"` |  |
| containerPort | int | `3000` |  |
| exchangeRate.apiBaseUrl | string | `""` |  |
| exchangeRate.refreshIntervalMs | string | `""` |  |
| exchangeRate.requestTimeoutMs | string | `""` |  |
| externalPostgres.database | string | `""` |  |
| externalPostgres.existingSecret | string | `""` |  |
| externalPostgres.existingSecretKey | string | `"password"` |  |
| externalPostgres.host | string | `""` |  |
| externalPostgres.port | int | `5432` |  |
| externalPostgres.user | string | `""` |  |
| extraEnv | list | `[]` |  |
| fullnameOverride | string | `""` |  |
| image.pullPolicy | string | `"IfNotPresent"` |  |
| image.repository | string | `"ghcr.io/soli0222/sui"` |  |
| image.tag | string | `""` |  |
| imagePullSecrets | list | `[]` |  |
| ingress.annotations | object | `{}` |  |
| ingress.className | string | `""` |  |
| ingress.enabled | bool | `false` |  |
| ingress.hosts[0].host | string | `"example.tld"` |  |
| ingress.hosts[0].paths[0].path | string | `"/"` |  |
| ingress.hosts[0].paths[0].pathType | string | `"Prefix"` |  |
| ingress.tls | list | `[]` |  |
| livenessProbe.failureThreshold | int | `3` |  |
| livenessProbe.httpGet.path | string | `"/"` |  |
| livenessProbe.httpGet.port | string | `"http"` |  |
| livenessProbe.initialDelaySeconds | int | `20` |  |
| livenessProbe.periodSeconds | int | `10` |  |
| livenessProbe.timeoutSeconds | int | `5` |  |
| mcp.maxConcurrentRequests | string | `""` |  |
| mcp.maxRequestsPerMinute | string | `""` |  |
| mcp.maxSessions | string | `""` |  |
| mcp.maxSessionsPerToken | string | `""` |  |
| mcp.oauth.maxConcurrentRequests | string | `""` |  |
| mcp.oauth.maxRequestsPerMinute | string | `""` |  |
| mcp.oauth.resourceUrl | string | `""` |  |
| nameOverride | string | `""` |  |
| nodeSelector | object | `{}` |  |
| podAnnotations | object | `{}` |  |
| podLabels | object | `{}` |  |
| podSecurityContext.runAsGroup | int | `1000` |  |
| podSecurityContext.runAsNonRoot | bool | `true` |  |
| podSecurityContext.runAsUser | int | `1000` |  |
| podSecurityContext.seccompProfile.type | string | `"RuntimeDefault"` |  |
| postgresql.auth.database | string | `"sui"` |  |
| postgresql.auth.existingSecret | string | `""` |  |
| postgresql.auth.existingSecretKey | string | `"POSTGRES_PASSWORD"` |  |
| postgresql.auth.user | string | `"sui"` |  |
| postgresql.enabled | bool | `true` |  |
| postgresql.image.pullPolicy | string | `"IfNotPresent"` |  |
| postgresql.image.repository | string | `"postgres"` |  |
| postgresql.image.tag | string | `"19.0-bookworm"` |  |
| postgresql.persistence.accessModes[0] | string | `"ReadWriteOnce"` |  |
| postgresql.persistence.enabled | bool | `true` |  |
| postgresql.persistence.existingClaim | string | `""` |  |
| postgresql.persistence.size | string | `"1Gi"` |  |
| postgresql.persistence.storageClass | string | `""` |  |
| postgresql.resources | object | `{}` |  |
| postgresql.service.port | int | `5432` |  |
| readinessProbe.failureThreshold | int | `3` |  |
| readinessProbe.httpGet.path | string | `"/"` |  |
| readinessProbe.httpGet.port | string | `"http"` |  |
| readinessProbe.initialDelaySeconds | int | `5` |  |
| readinessProbe.periodSeconds | int | `5` |  |
| readinessProbe.timeoutSeconds | int | `3` |  |
| replicaCount | int | `1` |  |
| resources | object | `{}` |  |
| securityContext.allowPrivilegeEscalation | bool | `false` |  |
| securityContext.capabilities.drop[0] | string | `"ALL"` |  |
| securityContext.readOnlyRootFilesystem | bool | `true` |  |
| service.port | int | `3000` |  |
| service.type | string | `"ClusterIP"` |  |
| serviceAccount.annotations | object | `{}` |  |
| serviceAccount.automount | bool | `false` | Mount a Kubernetes API token in the sui Pod. |
| serviceAccount.create | bool | `true` |  |
| serviceAccount.name | string | `""` |  |
| tolerations | list | `[]` |  |
| tracing.endpoint | string | `""` |  |
| tracing.serviceName | string | `"sui-backend"` |  |
| tracing.tracesEndpoint | string | `""` |  |

----------------------------------------------
Autogenerated from chart metadata using [helm-docs v1.14.2](https://github.com/norwoodj/helm-docs/releases/v1.14.2)
