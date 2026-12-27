# Include in the Zhiguang HTTPS server only after the provisioned gateway is running.
# The gateway and Nginx must share the loopback namespace. Preserve the URI prefix.
location = /native-dsh { return 308 /native-dsh/; }
location ^~ /native-dsh/ {
    proxy_pass http://127.0.0.1:18091;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Zhiguang-Tenant-Owner "";
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Zhiguang-Admin-View "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 300s;
}
