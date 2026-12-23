const os = require('os');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

// ==================== 配置 ====================
const PORT = parseInt(process.env.PORT || '3000', 10);

const NEZHA_SERVER = process.env.NEZHA_SERVER || "nezha.mingfei1981.eu.org";
const NEZHA_PORT = process.env.NEZHA_PORT || "443";
const NEZHA_KEY = process.env.NEZHA_KEY || "";

// VLESS + Argo 配置
const ARGO_PORT = parseInt(process.env.ARGO_PORT || '25874', 10);
const UUID = process.env.UUID || "faacf142-dee8-48c2-8558-641123eb939c";
const ARGO_DOMAIN = process.env.ARGO_DOMAIN || "";
const ARGO_AUTH = process.env.ARGO_AUTH || "";
const WS_PATH = process.env.WS_PATH || "/muc";
// ==============================================

const INDEX_HTML_PATH = path.join(__dirname, 'index.html');
const AGENT_PATH = path.join(__dirname, 'iccagent');
const AGENT_TMP_PATH = path.join(__dirname, '.iccagent.tmp');

const SINGBOX_PATH = path.join(__dirname, 'singbox');
const SINGBOX_TMP_PATH = path.join(__dirname, '.singbox.tmp');
const SINGBOX_CONFIG_PATH = path.join(__dirname, 'singbox.json');

const CLOUDFLARED_PATH = path.join(__dirname, 'cloudflared-linux');
const CLOUDFLARED_TMP_PATH = path.join(__dirname, '.cloudflared-linux.tmp');

let agentProcess = null;
let singboxProcess = null;
let cloudflaredProcess = null;

// 生成 index.html
function ensureIndexHtml() {
    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>服务运行中</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
            color: #e0e0e0;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .card {
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 16px;
            padding: 40px 50px;
            max-width: 560px;
            width: 100%;
            text-align: center;
            box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
            backdrop-filter: blur(10px);
        }
        h1 {
            font-size: 26px;
            margin-bottom: 12px;
            color: #4ade80;
        }
        .status {
            display: inline-block;
            background: rgba(74, 222, 128, 0.15);
            color: #4ade80;
            padding: 6px 16px;
            border-radius: 20px;
            font-size: 14px;
            margin-bottom: 28px;
        }
        .poem {
            font-size: 22px;
            letter-spacing: 0.12em;
            line-height: 1.8;
            color: #f0f0f0;
            margin: 20px 0;
            padding: 16px 20px;
            border-left: 4px solid #e94560;
            text-align: left;
            background: rgba(0,0,0,0.15);
            border-radius: 0 8px 8px 0;
        }
        .info {
            margin-top: 24px;
            font-size: 13px;
            color: #a0aec0;
        }
    </style>
</head>
<body>
    <div class="card">
        <h1>服务运行中</h1>
        <div class="status">● Online</div>
        <div class="poem">想当年，金戈铁马，气吞万里如虎。</div>
        <div class="info">健康检查正常</div>
    </div>
</body>
</html>`;
    fs.writeFileSync(INDEX_HTML_PATH, html, 'utf8');
    console.log('[Init] index.html 已生成');
}

// HTTP 服务（返回静态页面）
const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
        pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch (_) {
        pathname = '/';
    }

    if (pathname === '/' || pathname === '/index.html') {
        fs.readFile(INDEX_HTML_PATH, (err, data) => {
            if (err) {
                res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('OK');
            } else {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(data);
            }
        });
    } else {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('OK');
    }
});

server.listen(PORT, () => {
    console.log(`[Server] 静态服务已启动，端口: ${PORT}`);
});

function isArm64() {
    const arch = os.arch().toLowerCase();
    return arch === 'arm64' || arch === 'aarch64';
}

// 静默下载到临时文件并校验非空后覆盖
function downloadBinary(url, dest, tmpDest) {
    try {
        if (fs.existsSync(tmpDest)) {
            fs.unlinkSync(tmpDest);
        }
        execFileSync('curl', ['-sL', '--fail', '--connect-timeout', '15', '--max-time', '120', url, '-o', tmpDest], {
            stdio: 'ignore'
        });

        const stat = fs.statSync(tmpDest);
        if (!stat.isFile() || stat.size < 1024) {
            throw new Error('下载文件过小或无效');
        }

        fs.chmodSync(tmpDest, 0o755);
        fs.renameSync(tmpDest, dest);
        return true;
    } catch (e) {
        if (fs.existsSync(tmpDest)) {
            try { fs.unlinkSync(tmpDest); } catch (_) {}
        }
        return false;
    }
}

function getAgentUrl() {
    if (isArm64()) {
        return "https://btpp.mu2023.eu.org/download/audios%2Ficcagent";
    }
    return "https://btpp.mu2023.eu.org/download/videos%2Ficcagent";
}

function getSingboxUrl() {
    if (isArm64()) {
        return "https://hax.mingfei1980.eu.org/download/arm64%2Fsingbox";
    }
    return "https://hax.mingfei1980.eu.org/download/amd64%2Fsingbox";
}

function getCloudflaredUrl() {
    if (isArm64()) {
        return "https://hax.mingfei1980.eu.org/download/arm64%2Fcloudflared-linux";
    }
    return "https://hax.mingfei1980.eu.org/download/amd64%2Fcloudflared-linux";
}

function spawnAgent() {
    if (agentProcess && agentProcess.exitCode === null) {
        return;
    }

    const tlsPorts = ["443", "8443", "2096", "2087", "2083", "2053"];
    const serverAddr = NEZHA_PORT ? `${NEZHA_SERVER}:${NEZHA_PORT}` : NEZHA_SERVER;
    const args = ["-s", serverAddr, "-p", NEZHA_KEY];

    if (tlsPorts.includes(String(NEZHA_PORT))) {
        args.push("--tls");
    }

    try {
        const child = spawn(AGENT_PATH, args, {
            stdio: 'ignore',
            detached: true
        });
        child.unref();
        agentProcess = child;
        console.log(`[Nezha] 探针已启动 (PID: ${child.pid})`);

        child.on('exit', (code, signal) => {
            if (agentProcess === child) {
                agentProcess = null;
            }
            console.log(`[Nezha] 探针退出 (code=${code}, signal=${signal})，5秒后尝试重新拉起...`);
            setTimeout(() => {
                startNezha();
            }, 5000);
        });
    } catch (e) {
        console.log('[Nezha] 启动失败:', e.message);
    }
}

// 启动哪吒
function startNezha() {
    if (!NEZHA_SERVER || !NEZHA_KEY) {
        console.log('[Nezha] 未配置，跳过');
        return;
    }

    if (!fs.existsSync(AGENT_PATH) || fs.statSync(AGENT_PATH).size < 1024) {
        const nezhaUrl = getAgentUrl();
        console.log('[Nezha] 正在下载探针...');
        const ok = downloadBinary(nezhaUrl, AGENT_PATH, AGENT_TMP_PATH);
        if (!ok) {
            console.log('[Nezha] 下载失败，10秒后重试...');
            setTimeout(() => {
                startNezha();
            }, 10000);
            return;
        }
    }

    spawnAgent();
}

// 生成 sing-box 配置文件（VLESS + WebSocket）
function ensureSingboxConfig() {
    const normalizedPath = WS_PATH.startsWith('/') ? WS_PATH : `/${WS_PATH}`;
    const config = {
        log: {
            level: "warn"
        },
        inbounds: [
            {
                type: "vless",
                tag: "vless-in",
                listen: "127.0.0.1",
                listen_port: ARGO_PORT,
                users: [
                    {
                        uuid: UUID,
                        flow: ""
                    }
                ],
                transport: {
                    type: "ws",
                    path: normalizedPath
                }
            }
        ],
        outbounds: [
            {
                type: "direct",
                tag: "direct"
            }
        ]
    };

    fs.writeFileSync(SINGBOX_CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
    console.log(`[Singbox] 配置已生成 (监听 127.0.0.1:${ARGO_PORT}, 路径 ${normalizedPath})`);
}

function spawnSingbox() {
    if (singboxProcess && singboxProcess.exitCode === null) {
        return;
    }

    try {
        ensureSingboxConfig();
        const child = spawn(SINGBOX_PATH, ["run", "-c", SINGBOX_CONFIG_PATH], {
            stdio: 'ignore',
            detached: true
        });
        child.unref();
        singboxProcess = child;
        console.log(`[Singbox] VLESS 服务已启动 (PID: ${child.pid})`);

        child.on('exit', (code, signal) => {
            if (singboxProcess === child) {
                singboxProcess = null;
            }
            console.log(`[Singbox] 进程退出 (code=${code}, signal=${signal})，5秒后尝试重新拉起...`);
            setTimeout(() => {
                startSingbox();
            }, 5000);
        });
    } catch (e) {
        console.log('[Singbox] 启动失败:', e.message);
    }
}

function startSingbox() {
    if (!UUID || !ARGO_PORT) {
        console.log('[Singbox] UUID 或 ARGO_PORT 未配置，跳过');
        return;
    }

    if (!fs.existsSync(SINGBOX_PATH) || fs.statSync(SINGBOX_PATH).size < 1024) {
        const singboxUrl = getSingboxUrl();
        console.log('[Singbox] 正在下载内核...');
        const ok = downloadBinary(singboxUrl, SINGBOX_PATH, SINGBOX_TMP_PATH);
        if (!ok) {
            console.log('[Singbox] 下载失败，10秒后重试...');
            setTimeout(() => {
                startSingbox();
            }, 10000);
            return;
        }
    }

    spawnSingbox();
}

function spawnCloudflared() {
    if (cloudflaredProcess && cloudflaredProcess.exitCode === null) {
        return;
    }

    try {
        const args = ["tunnel", "--no-autoupdate", "run", "--token", ARGO_AUTH];
        const child = spawn(CLOUDFLARED_PATH, args, {
            stdio: 'ignore',
            detached: true
        });
        child.unref();
        cloudflaredProcess = child;
        console.log(`[Argo] cloudflared 隧道已启动 (PID: ${child.pid}, 域名: ${ARGO_DOMAIN})`);

        child.on('exit', (code, signal) => {
            if (cloudflaredProcess === child) {
                cloudflaredProcess = null;
            }
            console.log(`[Argo] cloudflared 退出 (code=${code}, signal=${signal})，5秒后尝试重新拉起...`);
            setTimeout(() => {
                startCloudflared();
            }, 5000);
        });
    } catch (e) {
        console.log('[Argo] cloudflared 启动失败:', e.message);
    }
}

function startCloudflared() {
    if (!ARGO_AUTH) {
        console.log('[Argo] ARGO_AUTH 未配置，跳过');
        return;
    }

    if (!fs.existsSync(CLOUDFLARED_PATH) || fs.statSync(CLOUDFLARED_PATH).size < 1024) {
        const cfUrl = getCloudflaredUrl();
        console.log('[Argo] 正在下载 cloudflared...');
        const ok = downloadBinary(cfUrl, CLOUDFLARED_PATH, CLOUDFLARED_TMP_PATH);
        if (!ok) {
            console.log('[Argo] 下载失败，10秒后重试...');
            setTimeout(() => {
                startCloudflared();
            }, 10000);
            return;
        }
    }

    spawnCloudflared();
}

function printVlessInfo() {
    const normalizedPath = WS_PATH.startsWith('/') ? WS_PATH : `/${WS_PATH}`;
    const encodedPath = encodeURIComponent(normalizedPath);
    const vlessUrl = `vless://${UUID}@${ARGO_DOMAIN}:443?encryption=none&security=tls&sni=${ARGO_DOMAIN}&type=ws&host=${ARGO_DOMAIN}&path=${encodedPath}#Argo-VLESS`;

    console.log('==================== VLESS 节点信息 ====================');
    console.log(`地址 (Address) : ${ARGO_DOMAIN}`);
    console.log(`端口 (Port)    : 443`);
    console.log(`UUID           : ${UUID}`);
    console.log(`传输协议       : ws`);
    console.log(`TLS            : tls (SNI: ${ARGO_DOMAIN})`);
    console.log(`路径 (Path)    : ${normalizedPath}`);
    console.log(`本地转发端口   : 127.0.0.1:${ARGO_PORT}`);
    console.log(`链接           : ${vlessUrl}`);
    console.log('========================================================');
}

// 主流程
ensureIndexHtml();
startNezha();
startSingbox();
startCloudflared();
printVlessInfo();