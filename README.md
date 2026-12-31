# WebDE

一个在 Web 上运行的服务器面板，提供类似 Linux 桌面环境的操作体验，基于 [LayUI](https://layui.dev/) 2.14.0 构建。

## 功能特性

- **桌面体验**：登录/锁屏界面、桌面图标、开始菜单、任务栏、窗口拖动/缩放/最大化/最小化、托盘菜单与桌面右键菜单。
- **文件管理**：浏览、过滤、新建文件/文件夹、重命名、删除、上传（按钮与拖放）、下载、图片预览，支持在编辑器中打开文本文件或在当前目录打开终端。
- **终端**：通过服务端 Shell 执行命令，支持命令历史、快捷命令、`cd` 切换目录（限制在面板根目录内）、Ctrl+L 清屏、超时终止与输出截断。
- **系统监视器**：实时 CPU/内存/根磁盘/负载卡片、CPU 与内存历史曲线、进程列表排序/搜索/结束进程。
- **服务器信息**：系统、处理器、内存、交换分区、磁盘分区、网络接口与面板信息。
- **文本编辑器**：打开与保存文件、行号、行列状态、Tab 缩进、自动换行、未保存更改提示、Ctrl+S 保存。
- **设置**：深色/浅色主题、六款桌面壁纸、会话锁定与退出登录。
- **响应式布局**：窄屏和移动端自动调整窗口与各应用布局。

## 技术栈

- 后端：Node.js（>= 18，ESM），仅使用内置模块，无需安装任何 npm 依赖。
- 前端：原生 JavaScript 模块 + LayUI 2.14.0（已内置在 `public/vendor/layui/`）。
- 认证：服务端随机令牌，保存在 `HttpOnly`、`SameSite=Lax` 的 Cookie 中；登录失败按 IP 限流。

## 快速开始

要求 Node.js 18 或更高版本：

```bash
# 直接启动（默认监听 0.0.0.0:8080，默认密码 admin，根目录 /）
npm start

# 推荐：显式指定访问密码与允许访问的目录
WEBDE_PASSWORD='请替换为强密码' WEBDE_ROOT=/srv/webde PORT=8080 npm start
```

启动后浏览器访问 `http://localhost:8080`。

> **安全提示**：默认密码为 `admin`，且默认 `WEBDE_ROOT` 为系统根目录 `/`，终端可执行任意命令。仅应部署在可信网络中；生产环境请务必设置强密码，并通过防火墙或反向代理限制访问来源。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WEBDE_PASSWORD` | `admin` | 登录/解锁密码 |
| `WEBDE_ROOT` | `/` | 面板允许访问的文件根目录（会解析为真实路径） |
| `WEBDE_HOST` | `0.0.0.0` | 监听地址 |
| `PORT` / `WEBDE_PORT` | `8080` | 监听端口（优先使用 `PORT`） |
| `WEBDE_USER` | 当前系统用户 | 面板显示的用户名 |
| `WEBDE_EXEC_TIMEOUT_MS` | `15000` | 终端命令超时时间（毫秒） |

## 快捷键

- `Ctrl` + `Alt` + `T`：打开终端
- `Ctrl` + `Alt` + `L`：锁定屏幕
- 编辑器内 `Ctrl` + `S`：保存文件
- 终端内 `↑` / `↓`：浏览命令历史；`Ctrl` + `L`：清屏；`Ctrl` + `C`：清空当前输入
- 文件列表：`Enter` 打开，`F2` 重命名，`Delete` 删除

## 目录结构

```text
.
├── server.js            # HTTP 服务、静态资源与 API 路由
├── lib/
│   ├── config.js        # 环境变量与大小限制
│   ├── http.js          # 请求/响应与错误处理
│   ├── auth.js          # 登录、会话 Cookie、限流
│   ├── files.js         # 路径安全校验与文件操作
│   ├── system.js        # 系统信息、磁盘、网络与进程
│   └── exec.js          # Shell 命令执行与超时控制
└── public/
    ├── index.html       # 单页入口
    ├── css/desktop.css  # 桌面与各应用样式
    ├── js/              # 桌面外壳、窗口管理器、API 与各应用
    └── vendor/layui/    # 内置的 LayUI 2.14.0
```

## API 概览

除 `/api/session` 与 `/api/login` 外，所有 `/api/*` 接口都需要有效会话。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/session` | 获取当前会话与主机信息 |
| `POST` | `/api/login` | 登录并设置会话 Cookie |
| `POST` | `/api/logout` | 退出登录 |
| `GET` | `/api/system` | 获取系统、CPU、内存、磁盘、网络等信息 |
| `GET` | `/api/processes` | 获取进程列表（支持 `sort=cpu\|mem\|rss\|pid`、`limit`） |
| `POST` | `/api/processes/kill` | 向指定 PID 发送允许的信号（默认 `SIGTERM`） |
| `POST` | `/api/exec` | 在指定目录执行 Shell 命令 |
| `GET` | `/api/files?path=` | 列出目录内容 |
| `GET` | `/api/file?path=` | 读取文本文件 |
| `POST` | `/api/file` | 写入文本文件 |
| `POST` | `/api/mkdir` | 创建目录 |
| `POST` | `/api/rename` | 重命名路径 |
| `POST` | `/api/delete` | 删除文件或目录 |
| `POST` | `/api/upload` | 上传文件（Base64） |
| `GET` | `/api/download?path=&inline=1` | 下载文件；栅格图片可内联预览 |

## 限制

- 文件读取：2 MB；文本写入：10 MB；单文件上传：25 MB；命令输出：512 KB（超出会截断）。
- 命令默认超时：15 秒，超时后终止整个进程组。
- 所有文件操作均被限制在 `WEBDE_ROOT` 内，符号链接逃逸与路径穿越会被拒绝。
- 会话保存在服务端内存中，重启服务后需要重新登录。

## License

[MIT](./LICENSE)
