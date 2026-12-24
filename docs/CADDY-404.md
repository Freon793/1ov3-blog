# 404 错误页：Caddy 侧需要的配置

## 问题

构建产物里一直有 `404.html`，直接访问 `/404.html` 能看到自定义错误页；但访问一个真实不存在的路径时，Caddy 的 `file_server` 返回的是它自己的空 404 响应（0 字节），而不是这份页面。2026-12 体检在 Caddy 源站与公网都复现了。

静态站点要让错误响应带上自定义页面，需要让 Caddy 在出错时把 URI 重写到 `/404.html` —— 这是服务器配置，仓库里的页面本身改不到。

## 需要加到站点块里的配置

`/srv/data/stacks/caddy/Caddyfile` 的 **`1ov3.me, www.1ov3.me` 站点块内部**（与 `root` / `file_server` / `header` 同级，不要放到全局块）：

```caddyfile
handle_errors {
    @notfound expression {err.status_code} == 404
    handle @notfound {
        rewrite * /404.html
        file_server
    }
}
```

说明：

- `handle_errors` 只在站点处理链出错时执行；`@notfound` 限定只接管 404。
- `rewrite` 只改内部 URI，不改浏览器地址栏；`file_server` 从站点根目录读出 `404.html`。
- 原始状态码 404 会保留（Caddy 在 `handle_errors` 中默认保留原错误码）。
- 只接管 404，不影响 5xx 等其它错误。

## 改完的验证步骤

```bash
# 先确认容器里 Caddyfile 的挂载路径（仓库里不保存服务器配置）
docker inspect caddy --format '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}'

# 备份 + 校验 + 重载（路径按上一步的输出调整）
cp /srv/data/stacks/caddy/Caddyfile /srv/data/stacks/caddy/Caddyfile.bak-$(date +%Y%m%d)
docker exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile

# 源站验证：304/404 状态 + 非空正文 + 回首页链接
curl -s -o /tmp/404.html -w '%{http_code} %{size_download}\n' -H 'Host: 1ov3.me' http://127.0.0.1:18080/__not-found-check/
grep -c 'lost-ghost' /tmp/404.html

# 公网验证（verify-live.mjs 已包含这条）
node scripts/verify-live.mjs https://1ov3.me
```

`scripts/verify-live.mjs` 的真实 404 断言的判据就是三条：HTTP 状态 404、正文含 `lost-ghost`（自定义页面）、含回首页链接。它默认连公网；本地预览服务不支持同样的错误页语义，所以本地只跑构建校验，404 的那条要等服务器配置生效后在线上验证。
