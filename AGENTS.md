# Repository instructions

- Put environment-specific backend settings in Nacos under the appropriate namespace. Manage application settings and credentials there when the service can retrieve them at runtime and Nacos access is restricted to the intended environment.
- Keep the settings needed before Nacos can be reached in the deployment or launch environment, including its address, namespace, and authentication. Avoid adding parallel `.env` or local YAML settings for application values already managed by Nacos.
