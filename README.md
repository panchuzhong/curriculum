# 课表管理系统

面向私人教师的单用户课表管理平台。支持周/月/年课表、班级管理、学生管理、排课、统计报表，提供 REST API 供 AI Agent 访问。

## 功能特性

### 课表管理
- **周课表**：时间轴网格，周一至周日，8:00-22:30，左右方向键切换周
- **月课表**：日历视图，课程色条按实际时间定位，点击跳转周课表，左右滑动或方向键切换月
- **年课表**：12 月概览，自动按年级/学科/竞赛分类，超限折叠，颜色与周/月课表统一，响应式布局（手机2列、桌面3列），左右方向键切换年，点击跳转月课表
- **键盘导航**（桌面端）：上/下方向键切换侧边栏页面，左/右方向键切换课表时段
- **排课冲突检测**：冲突课程并排显示，红色内嵌边框高亮（`ring-inset`），不遮挡网格线与列边界
- **法定节假日标记**：节假日/调休自动标注
- **今日高亮**：当天日期蓝色标记

### 班级管理
- 创建/编辑/删除班级（软删除，排课记录保留）
- 学科、年级、人数、单价、折扣、上课地点
- 竞赛课五角星标记
- 默认阶梯定价（可自定义）
- 班级详情分三个标签页：**基本信息**、**定价历史**（生效日期/人数/单价/优惠金额/原因）、**排课历史**
- **排课历史**：按日期范围列出该班每一节课（日期/星期/时间/时长/地点）并给出小计，表格可直接框选复制；表格上方可勾选日期是否带年份、是否显示星期/时长/地点（选择保存在本机，所有班级共用），关掉的列不会出现在复制内容里，去掉年份而列表又跨年时会给出提示；「复制表格」按钮一键复制当前显示的内容（与框选复制的一致，Tab 分列，可直接粘进表格软件；以 `=` `+` `-` `@` 开头的格前面加 `'`，与 CSV 导出同一条防公式规则）。默认范围按学期推导——今天在学期内取整个学期，today 落在学期之间（寒暑假）取整个空档；空档某一侧没有学期时，该侧退到该班第一/最后一节课，没有排课时退到今天；两侧推导出的窗口倒挂（互不相交）时直接显示全部排课。清空某一端的日期表示该方向不设限

### 学生管理
- 学生可属于多个班级
- 姓名、出生日期、电话、父母信息
- 按班级筛选

### 排课
- **手动排课**：点击课表空白时段
- **批量排课**：学期模式（从今天或学期开始日期较晚者起排，按周几自动生成，自动跳过节假日）+ 日期范围模式（前端支持每天/隔天/隔两天/每周间隔自动生成日期列表，API 接收显式日期数组）
- **批量调整**：同一班级、同一星期几、指定日期起批量修改时间/地点（`PUT /api/schedules/batch`），默认跨学期保护
- **批量删课**：支持三种模式 — 按 ID 数组、按班级+起始日期（默认学期保护）、按日期范围；删除前预览数量确认
- **单次调整**：每节课可独立修改时间、地点

### 统计报表
- 周报/月报/年报/自定义日期范围，按学科、年级、班级、月份统计
- 支持按班级筛选，切换班级后所有图表联动
- 排课次数、教学时长、预估收入
- 服务端汇总接口 `GET /api/schedules/summary`，支持 `classId` 过滤、`format=csv` 导出，带 60s 服务端缓存（写操作自动失效，响应头 `X-Report-Cache` 标示命中）
- 排课明细导出 `GET /api/schedules/export`，支持 `format=csv`（Excel 兼容 UTF-8 BOM）

### 操作日志
- 所有资源的增删改自动写入 audit_log（排课、班级、学生、节假日、定价阶梯、学期、教师安全操作）
- 记录操作前后数据，可按表名和操作类型查询（action: CREATE/UPDATE/DELETE/BATCH_CREATE/BATCH_UPDATE/BATCH_DELETE）

### 设置
- 学科管理（自定义学科及顺序）
- 定价阶梯管理
- 法定节假日管理（内置 2025-2026 数据，仅收录国务院已发布的年份，可手动修改）
- API Key 管理（供 AI Agent 使用）
- 修改密码

### 数据备份与还原
- `GET /api/backup`：导出全量数据为 JSON（班级、学生、班级-学生关联、排课、学期、节假日、定价阶梯、班级定价历史、操作日志），超过 50MB 返回 413
- `POST /api/backup/restore`：事务原子还原，teacherId 自动绑定当前账号防止越权

### 主题
- 深色/浅色模式切换，根据时间自动切换（19:00-7:00 暗色），侧边栏宽度可拖拽
- 课程色块按学科（色相）+年级（亮度/饱和度）自动着色，日/夜间模式自适应

### 周课表色块定位设计

色块采用绝对定位，与时间轴网格线的关系如下：

- **顶部**：`gridLine(start) + 1px`，即起始时间网格线下方 1px，不覆盖网格线
- **底部**：`gridLine(end)`，即结束时间网格线位置，紧贴网格线不覆盖
- **高度**：`duration / 60 × rowHeight - 1px`，最小 `rowHeight - 1px`
- **宽度**：前端 `100%`（单列）或 `100/totalCols%`（冲突分列）；导出图 `colW - 1px`
- **冲突分列**：重叠课程通过 `detectConflictGroups` → `assignColumns` 检测并分列并排，红色边框使用 inset 方式绘制（前端 `ring-inset`，导出 `box-shadow: inset`），确保不向外扩展覆盖相邻网格线或列边界

## 技术栈

- **前端**：React 19 + Vite + Tailwind CSS 4
- **后端**：Express 5
- **数据库**：SQLite（better-sqlite3 + Drizzle ORM）
- **图片生成**：Puppeteer

## 快速开始

### 环境要求

- Node.js >= 22.12

### 安装

```bash
git clone <repo-url>
cd new_curriculum
npm ci
```

### 配置

```bash
cp .env.example .env
```

编辑 `.env`（systemd `EnvironmentFile` 不支持行尾 `#` 注释，注释须单独成行）：

```env
# 服务端口（默认 8443）
PORT=8443
# 监听地址（默认仅本地，外网直接访问设为 0.0.0.0）
HOST=127.0.0.1
# JWT 密钥，必须至少 32 字符，不能使用示例值
JWT_SECRET=<32位以上随机字符串>
# JWT 有效期（默认 7 天）
JWT_EXPIRES_IN=7d
# 首次启动设为 true，注册后自动关闭
ALLOW_REGISTRATION=true
# 数据库路径
DB_PATH=./data/data.db
# Chromium 路径（服务器部署时填写，详见下方服务器依赖）
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
# 服务器时区（影响 range=today 等日期计算）
TZ=Asia/Shanghai
```

其余可选变量（`PUPPETEER_NO_SANDBOX`、`REPORT_CACHE_TTL_MS`、`REPORT_CACHE_MAX_SIZE`、`BASE`、`AMAP_KEY`）见 `.env.example`。

可用 `openssl rand -hex 32` 生成固定的 `JWT_SECRET`，写入 `.env` 后保持不变。

### 开发模式

```bash
npm run dev
```

- 前端热更新：http://localhost:5174
- 后端 API：http://localhost:8443

### 生产部署

```bash
npm run build
ALLOW_REGISTRATION=true node server/index.js
```

访问 http://localhost:8443，注册第一个账号后系统自动关闭注册。

部署到子目录时，在 `.env` 中设置 `BASE=/curriculum/` 后重新构建并重启服务，
通过 `http://localhost:8443/curriculum/` 访问。构建和运行须使用同一个 `BASE`。
API 仍位于同源的 `/api`；反向代理需同时转发 `/curriculum/` 和 `/api/`，保留路径前缀。

反向代理必须转发客户端 IP：服务端设置了 `trust proxy = 1`，把 `X-Forwarded-For`
的最后一项当作客户端地址用于限流。nginx 加上
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` 即可；不加的话
所有请求共用一个限流桶，任何人连错 10 次密码就会把全部用户挡在门外 15 分钟。

现有 TLS `server` 块可使用 [`deploy/nginx-locations.conf`](deploy/nginx-locations.conf)
替换原有的 `location /` 配置（保留域名、监听端口和证书设置）。它只把备份恢复路径的
请求体上限提高到 50 MB，与应用一致；其他路径仍为 1 MB。否则 Nginx 默认的
[`client_max_body_size 1m`](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)
会在应用收到请求前拒绝较大的备份。上线前先检查 `nginx -t`。

### 测试

```bash
npm test
npx playwright test
```

Playwright 端到端测试会启动本地开发服务，并默认使用 `data/e2e.db` 准备测试账号和稳定种子数据；也可以通过 `DB_PATH=... npx playwright test` 指定独立测试库（为防止误操作生产库，路径中须包含 `e2e`）。

### 服务器依赖（Ubuntu）

课表图片导出功能需要 Chromium：

```bash
sudo apt-get install -y chromium-browser fonts-liberation libasound2 \
  libatk-bridge2.0-0 libatk1.0-0 libcups2 libdrm2 libgbm1 libgtk-3-0 \
  libnspr4 libnss3 libxcomposite1 libxdamage1 libxfixes3 libxrandr2
```

然后在 `.env` 中指定：

```env
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
```

图片导出默认启用 Chromium 沙箱，服务应以普通用户运行。若出现 `No usable sandbox`，
按 [Puppeteer 沙箱说明](https://pptr.dev/troubleshooting#setting-up-chrome-linux-sandbox)
检查内核、AppArmor 和 Chromium 安装。应用不会在启动失败时自动关闭沙箱。
只有具备独立隔离措施的容器部署才应显式设置 `PUPPETEER_NO_SANDBOX=true`。

### 使用发布包

```bash
bash scripts/release.sh
package="curriculum-scheduler-v$(node -p "require('./package.json').version")"
tar -xzf "release/$package.tar.gz"
cd "$package"
test -e .env || install -m 600 .env.example .env
vim .env        # 修改 JWT_SECRET
./start.sh
```

### systemd 服务

以下命令从项目根目录运行。服务单元使用 `curriculum` 账号，数据库和还原前快照写入安装目录的 `data/`。
发布包内提供 `.env.example`。把新版本解压到已有安装目录时，会保留实际配置和数据库。

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin curriculum
sudo mkdir -p /opt/curriculum-scheduler
package="curriculum-scheduler-v$(node -p "require('./package.json').version")"
sudo tar -xzf "release/$package.tar.gz" --strip-components=1 -C /opt/curriculum-scheduler/
sudo test -e /opt/curriculum-scheduler/.env || sudo install -m 600 /opt/curriculum-scheduler/{.env.example,.env}
sudo vim /opt/curriculum-scheduler/.env
sudo npm ci --omit=dev --prefix /opt/curriculum-scheduler
sudo chown -R curriculum:curriculum /opt/curriculum-scheduler
sudo chmod 600 /opt/curriculum-scheduler/.env
sudo install -d -m 700 -o curriculum -g curriculum /opt/curriculum-scheduler/data
sudo find /opt/curriculum-scheduler/data -type f -exec chmod 600 {} +
sudo cp /opt/curriculum-scheduler/curriculum-scheduler.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable curriculum-scheduler
sudo systemctl start curriculum-scheduler
```

服务单元设置 `UMask=0077`，启动脚本也使用 `umask 077`，确保新建数据库、WAL 和
恢复快照仅服务用户可读。旧文件的权限不会被 umask 追溯修改，需执行上面的权限收紧步骤。
自定义 `DB_PATH` 时对实际数据目录做同样处理。手动启动 `node server/index.js` 前也应设置
`umask 077`。

已经以 root 跑着的旧部署需要在维护窗口内停服，确认已有备份，创建专用账号，调整安装目录
与实际数据目录的归属及权限，并**替换已安装的服务单元**；仅 daemon-reload 不会修改旧单元。
保留实际部署路径和环境设置，验证普通用户可以读配置、写数据且图片导出能启动沙箱，再
daemon-reload 并启动服务。以上步骤需由部署操作者执行，仓库更新不会自动修改生产环境。

## API 文档

启动后访问 `GET /api/agent/help` 获取完整机器可读 API 文档（JSON 格式）。

### 认证方式

- **JWT Token**：`POST /api/auth/login` 返回，通过 `Authorization: Bearer <token>` 传递
- **API Key**：在设置页面获取，通过 `X-API-Key: <key>` 传递，适合 AI Agent 长期使用

API Key 只保存 SHA-256 摘要与显示掩码，完整值仅在注册或轮换时返回，请当场保存。
数据库迁移 v6 会将旧的明文 key 转成摘要，现有调用方无需换 key。管理脚本 `info`
只显示掩码；升级后应先启动新版本完成数据库迁移，再使用新版管理脚本。
旧数据库备份仍可能含明文凭据，应继续限制访问；回退到不支持摘要的旧程序会使 API Key
认证不可用，回退需同时恢复对应旧数据库备份。

### 输入校验

注册和修改密码要求至少 8 个字符，且不超过 72 个 UTF-8 字节（汉字通常占 3 字节）。现有密码的登录方式保持兼容；历史上超过此限制的密码应重新设置，以避免 bcrypt 忽略超出部分。

所有写接口均使用 express-validator 校验输入，校验失败返回 `400 {error: "提示信息"}`。详细规则见 `GET /api/agent/help` 的 `validationRules` 字段。

ID、人数和计费分钟数限制在 JavaScript 安全整数范围内，继续接受十进制整数字符串。
报表遇到旧数据中的无效计费/定价或计算溢出时返回 `422 {error}`（JSON、CSV 一致），
请修正相关记录后重试，不再把这些结果显示为 `null` 或零收入。

### 写接口返回体约定

- **单资源 POST/PUT**：统一返回完整资源对象(含 `id` 与所有派生字段,如 classes 的 `isDeleted`、students 的 `classIds`、schedules 的 `class` 与 `warnings`)
- **单资源 DELETE**：返回 `{ok: true}`
- **批量端点**(`POST/PUT/DELETE /api/*/batch`、`POST /api/holidays/batch`):返回 `{count, ids?, ...}`,跨学期过滤时附加 `semesterFiltered` 与 `hint`;学期模式排到无节假日数据的年份时附加 `holidayDataMissing` 与 `hint`
- **错误**:统一 HTTP 状态码 + `{error: "..."}`,前端只看状态码,不依赖 `ok` 字段

### 端点一览

**系统**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/agent/help | API 帮助文档（需认证） |
| GET | /api/health | 健康检查（公开） |

**认证**
| 方法 | 路径 | 说明 |
|------|------|------|
| POST | /api/auth/register | 注册（需 ALLOW_REGISTRATION=true），返回 {token, apiKey} |
| POST | /api/auth/login | 登录，返回 JWT token |
| GET | /api/auth/profile | 获取个人信息（含 subjects；apiKey 为脱敏掩码 `abcd...wxyz`，完整 key 仅在注册或重置 API Key 时返回） |
| PUT | /api/auth/password | 修改密码（吊销所有旧 JWT，返回新 token 保持当前会话） |
| PUT | /api/auth/subjects | 更新学科列表 |
| PUT | /api/auth/api-key | 重新生成 API Key |

**班级**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/classes | 班级列表（不含已删除） |
| GET | /api/classes?includeDeleted=true | 全部班级（含已删除） |
| GET | /api/classes/:id | 获取单个班级详情 |
| GET | /api/classes/locations/suggest | 获取所有去重地点名称（班级+排课合并去重） |
| POST | /api/classes | 创建班级 |
| PUT | /api/classes/:id | 更新班级 |
| DELETE | /api/classes/:id | 删除班级（软删除） |
| POST | /api/classes/:id/restore | 恢复已删除的班级（deleted: true→false） |
| GET | /api/classes/:classId/students | 获取指定班级的学生列表 |
| POST | /api/classes/:classId/students | 在指定班级下创建学生并自动关联 |
| DELETE | /api/classes/:classId/students/:studentId | 从指定班级移除学生（仅解除关联） |

**班级定价历史**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/classes/:classId/pricing | 获取班级定价历史（按生效日期降序） |
| POST | /api/classes/:classId/pricing | 新增定价版本（同步更新班级当前定价） |
| PUT | /api/classes/:classId/pricing/:pricingId | 修改定价记录 |
| DELETE | /api/classes/:classId/pricing/:pricingId | 删除定价记录（至少保留一条） |

**学生**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/students | 所有学生（含 classIds） |
| GET | /api/students/by-class/:classId | 指定班级的学生 |
| POST | /api/students | 创建学生（可指定 classIds） |
| PUT | /api/students/:id | 更新学生 |
| DELETE | /api/students/:id | 删除学生 |

**排课**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/schedules?start=&end= | 获取日期范围内排课（含班级信息）；支持 &classId=1,2,3 逗号分隔多班级过滤、&studentId=N 按学生所属班级过滤、&limit=N&offset=N 分页（limit 上限 1000）；范围超过 365 天且未指定 classId/studentId 时返回 400 |
| GET | /api/schedules?range=today\|tomorrow\|week\|month | 快捷范围查询 |
| GET | /api/schedules/:id | 获取单条排课详情 |
| POST | /api/schedules | 创建单次排课，返回完整对象（同一 classId+date+startTime 重复返回 409） |
| PUT | /api/schedules/:id | 更新排课，返回完整对象 |
| DELETE | /api/schedules/:id | 删除单条排课 |
| DELETE | /api/schedules/batch | 批量删除（byIds / byClassId+fromDate / byDateRange 三种模式） |
| POST | /api/schedules/batch | 批量创建（学期模式/日期模式） |
| PUT | /api/schedules/batch | 批量调整时间/地点，或用 `dayShift` 整体平移日期（同班级同星期几，指定日期起）；支持 `dryRun` 预览 |
| GET | /api/schedules/summary?start=&end= | 课时与收入汇总统计（同样支持 range 快捷参数；可加 &classId=1,2,3 按班级过滤、&format=csv 导出） |
| GET | /api/schedules/export?start=&end= | 排课明细导出（同样支持 range 快捷参数；可加 &classId=1,2,3 按班级过滤、&format=csv 导出） |
| GET | /api/schedules/free-slots?date= | 查询单日空闲时段（可加 after=&before= 或 dayStart=&dayEnd= 限制时段、&minDuration=N 过滤最短时长） |
| GET | /api/schedules/free-slots?start=&end= | 查询多日空闲时段（可加 after=&before= 或 dayStart=&dayEnd=、&minDuration=N） |
| GET | /api/schedules/conflicts | 查询冲突排课分组（可加 start=&end=&limit=&classId=1,2,3 按班级过滤） |

**学期**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/semesters | 学期列表 |
| POST | /api/semesters | 创建学期 |
| PUT | /api/semesters/:id | 更新学期 |
| DELETE | /api/semesters/:id | 删除学期 |

**节假日**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/holidays | 所有节假日记录 |
| GET | /api/holidays/:year | 指定年份节假日 |
| POST | /api/holidays | 添加节假日/调休 |
| POST | /api/holidays/batch | 批量导入（最多 365 项） |
| PUT | /api/holidays/:id | 更新 |
| DELETE | /api/holidays/:id | 删除 |

**定价阶梯**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/pricing-tiers | 定价阶梯列表 |
| POST | /api/pricing-tiers | 创建阶梯 |
| PUT | /api/pricing-tiers/:id | 更新阶梯 |
| DELETE | /api/pricing-tiers/:id | 删除阶梯 |

**图片**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/schedule-image?start=&end= | 生成周课表 PNG；支持 range=today\|tomorrow\|week\|month 快捷参数；theme=light\|dark\|auto（默认 auto）；rowH=16-60（默认 40）；scale=0.25-4（默认 3）；highlight=YYYY-MM-DD |
| GET | /api/schedule-image/monthly?year=&month= | 生成月课表日历网格 PNG；month=0-11（0=1月）；支持 endYear/endMonth 导出多个月份 |
| GET | /api/schedule-image/yearly?year= | 生成年课表概览 PNG（12 月卡片 + 年度统计）；支持 theme=light\|dark\|auto（默认 auto）和 endYear 导出多个年份 |

**操作日志**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/audit-log | 查询操作日志，支持 limit（默认 100，上限 500）/ table / action 过滤（action: CREATE/UPDATE/DELETE/BATCH_CREATE/BATCH_UPDATE/BATCH_DELETE） |
| DELETE | /api/audit-log/cleanup?keep= | 清理当前老师较旧的操作日志，默认保留最近 10000 条 |

**地理编码**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/geocode?address=... | 地理编码（需认证） |
| GET | /api/geocode/status | 检查地理编码服务可用性（需认证） |

**备份**
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/backup | 导出全量数据 JSON |
| POST | /api/backup/restore | 从 JSON 原子还原（事务，teacherId 强制绑定） |

### 批量排课

**学期模式**（自动跳过节假日）：
```json
POST /api/schedules/batch
{
  "classId": 1,
  "semesterId": 1,
  "weekday": 1,
  "startTime": "08:00",
  "endTime": "10:00"
}
```

**日期模式**（最多 365 项）：
```json
POST /api/schedules/batch
{
  "classId": 1,
  "dates": ["2026-07-01", "2026-07-08", "2026-07-15"],
  "startTime": "09:00",
  "endTime": "11:00"
}
```

两种模式均支持可选参数：`durationBilling` 手动指定计费时长（分钟，默认为 endTime-startTime），`preview: true` 仅返回 `{count, dates}` 预览不实际创建。学期模式仅对有节假日数据的年份跳过节假日；若排课日期落在没有实际生效节假日的年份（既无内置数据，或库里只有这一年的调休——库里有这一年的记录时内置数据整年不用），响应会附加 `holidayDataMissing`（年份数组）与 `hint`，提示先导入该年份的节假日。开始时间使用 `00:00-23:59`；结束时间推荐使用普通钟表时间 `00:00-23:59`，`endTime < startTime` 表示跨午夜。接口兼容 `24:00-47:59` 形式的结束时间，保存时会归一为普通钟表时间。排课时长须大于 0 且小于 24 小时（开始时间等于结束时间、或跨度满 24 小时会被拒绝，返回 400 `排课时长须大于 0 且小于 24 小时`）。日期模式下若日期跨越学期边界（部分在学期内、部分在学期外）默认返回 400，可传 `crossSemester: true` 绕过。

### 批量删课

每个请求选择一种删除方式。混用 ID、起始日期或日期区间的选择条件会返回 400，已有排课保持原样。按日期区间删除时可以同时提供班级筛选。

**按 ID 数组**：
```json
DELETE /api/schedules/batch
{"ids": [10, 11, 12]}
```
返回 `{"count": 3, "ids": [10, 11, 12]}`（ids 最多 500 项）

**按班级+起始日期（默认学期保护）**：
```json
DELETE /api/schedules/batch
{"classId": 1, "fromDate": "2026-05-11"}
```
仅删除 `date >= fromDate` 的排课；`semesterOnly` 默认 `true`，跨学期时自动过滤并返回 `semesterFiltered` 和 `hint`。设为 `false` 绕过学期限制。日期无效的学期行（如旧备份还原的 `2026-9-1`）不参与学期判断，可在学期管理页修正。

**按日期范围（可附加 classId）**：
```json
DELETE /api/schedules/batch
{"classId": 1, "start": "2026-05-01", "end": "2026-05-31"}
```

三种模式均支持 `dryRun: true` 仅预览匹配记录而不实际删除，返回包含 `count` 与 `ids` 的响应体，且带 `dryRun: true` 以区别于真跑。

### 批量调整排课

修改同一班级在指定范围内课程的时间、地点，或把日期整体平移：

```json
PUT /api/schedules/batch
{
  "classId": 1,
  "fromDate": "2026-05-01",
  "weekday": 6,
  "semesterOnly": true,
  "updates": { "startTime": "14:00", "endTime": "16:00" }
}
```

- `classId`（必填）：班级 ID
- `fromDate`（可选）：YYYY-MM-DD，只修改该日期及之后的课
- `toDate`（可选）：YYYY-MM-DD，只修改该日期及之前的课；未传 `fromDate` 时下界默认为今天
- `weekday`（可选）：0=周日，1=周一…6=周六；省略时匹配所有星期几
- `fromDate`、`toDate` 与 `weekday` 至少传一个,防止误改全部
- 改日期（`dayShift`）、时间（`startTime`/`endTime`）或计费时长（`durationBilling`）时，`fromDate` 与 `toDate` 至少传一个，否则 400：只给 `weekday` 时候选集是该班**历史上所有**这个星期几的课，改时间会重算已经计费的课时，而审计日志不记旧值、改了就还原不回来。只改地点不受此限
- `semesterOnly`（默认 `true`）：跨学期保护开关。**仅在候选记录跨学期(部分在内、部分在外)时生效**,过滤掉学期外的部分；全部在学期内或全部在学期外时本参数不影响这道过滤。带 `dayShift` 时另有一条：会把原本在学期内的课挪出学期就整单拒绝，即使候选全在学期内也一样。设为 `false` 同时关掉这两道保护
- `updates` 只允许：`startTime`, `endTime`, `durationBilling`, `locationName`, `locationLat`, `locationLng`, `dayShift`
- 修改时间时自动重算 `durationBilling`
- 跨学期被过滤时返回体附加 `semesterFiltered`(过滤数量)与 `hint`(提示文案)
- `dryRun`（默认 `false`）：只预览不写库。响应带 `dryRun: true` 以区别于真跑，其余字段与真跑一致（`dayShift` 时另含 `dates:[{id,from,to}]`）。校验和冲突检查照常执行，所以预览看到的 400/409 就是真跑一次的结果；`warnings` 也按改完后的样子算好一并返回

#### dayShift：整体平移日期

没有 `date` 字段可以批量赋值——`updates` 是「一组常量套到所有匹配行」，把日期当常量写就是把整学期的课压到同一天。要表达「周四的课统一改到周五」，用相对位移：

```json
PUT /api/schedules/batch
{ "classId": 1, "fromDate": "2026-09-01", "weekday": 4, "dryRun": true,
  "updates": { "dayShift": 1 } }
```

带 `dayShift` 时必须给出日期下界（`fromDate`，或 `toDate`——此时下界默认为今天），
否则 400：只给 `weekday` 时候选集是该班**历史上所有**这个星期几的课，会把已经上完、
已经计费的课一起改期。`fromDate` 填实际开始改的那天，别填已经过去的日期。`dayShift: 0`
什么都不挪，按没传处理。

- `dayShift`：整数，-3650 ~ 3650，正数往后挪、负数往前挪。`fromDate + weekday:4 + dayShift:1` = 从某天起周四改周五；`fromDate + dayShift:7` = 整体推迟一周
- 排课 **id 保持不变**（不是删了重建），挂在这些 id 上的东西不会断
- 会把原本在学期内的课**挪出学期**时整单拒绝（400，说明数量和示例日期），不做部分移动——留下的那几节会变成拦住其他几节的障碍物。`semesterOnly: false` 可以照挪，但它同时会取消跨学期过滤：这次因跨学期被排除的课也会一起挪，400 的报错和 `semesterFiltered` 字段会说明有几节。原本就全在学期外的课不受此约束；日期格式坏了的学期行不参与判断
- 改完后（日期, 开始时间）与该班级另一节课重复时返回 **409 且一行都不改**，报错指明是哪几条。两种撞法都查：这批课彼此撞上（例如同一天两节统一改到同一时间），或撞上一节不在本次修改范围内的课。报错**不会**建议放宽范围——那会把无关的课一起挪走，怎么处理由你决定
- 该班只要有一节课的日期在库里就解析不了（历史数据里的 `2026-2-1` 之类），改日期就返回 400 并指明是哪一条——它的真实日期不确定，没法判断是否在这次范围内
- 位移后有课落在节假日时，返回体附加 `holidayDates`（日期数组）——只提示，不拦截
- 目标年份没有实际生效的节假日时附加 `holidayDataMissing`（既无内置数据，或库里只有这一年的调休、没有节假日——库里有这一年的记录时内置数据整年不用）：这时 `holidayDates` 为空**不代表**没落在节假日
- 改了日期或时间后与其他排课重叠时附加 `warnings: [{id, date, conflicts}]`：`id`/`date` 是**被修改的那节**，`conflicts` 才是与它重叠的课，其元素形状同 `POST /api/schedules` 的 `warnings`（两者外层不同，别拿同一段代码处理）。只提示不拦截；按改完后的样子计算，`dryRun` 里也有
- 以上几项同时出现时，`hint` 用「；」把各项说明拼在一起

### 导出排课明细

```
GET /api/schedules/export?start=2026-05-01&end=2026-05-31
GET /api/schedules/export?start=2026-05-01&end=2026-05-31&format=csv
```

JSON 格式含完整班级信息（`class` 字段）；CSV 含中文列头、星期中文名、UTF-8 BOM（Excel 直接打开不乱码）。

### 备份与还原

```bash
# 导出
curl -H "X-API-Key: <key>" http://localhost:8443/api/backup -o backup.json

# 还原
curl -X POST -H "X-API-Key: <key>" -H "Content-Type: application/json" \
  http://localhost:8443/api/backup/restore -d @backup.json
```

`classes`、`students`、`schedules` 必须为数组；其余表字段可省略以兼容旧备份，但字段存在时必须为数组（包括 `null` 在内的非数组值返回 400，原数据保留）。

还原为事务原子操作：先删除当前教师所有数据，再分批写入并为记录分配新 ID，班级、学生、排课和定价之间的关联会自动重映射，因此不会与其他账号的全局 ID 冲突。还原时 `teacherId` 强制覆盖为当前认证账号。成功返回 `{ok: true, preRestoreSnapshot, restored: {classes, students, classStudents, schedules, semesters, holidays, classPricing, pricingTiers, auditLog}}`。还原前必须成功保存当前数据快照到 `data/.backup_pre_restore_<teacherId>_<uuid>.json`，快照失败会返回 500 并中止还原（每个教师最多保留 5 份，互不影响）。写快照不卡大小，但撤销要把它整个读回内存，那一侧卡 50 MB：快照超过这个数时响应不带 `preRestoreSnapshot`，改为带 `preRestoreSnapshotUnavailable`——发一个拿回来只会换 413 的句柄，比直说没有可用撤销点更坏（文件仍在磁盘上）。

还原不会因个别坏行拒绝整个文件，而是丢弃这些行并把条数按表放在 `skipped` 里：引用的班级/学生不在本文件内，或 `schedules.date`/`holidays.date` 越界、非法（日期范围为 1900-01-01 ~ 2999-12-31；这两张表的读取路径全都按区间查，写进去也看不到）。`semesters` 和 `classPricing` 的越界日期不丢（界面上改得了，而且定价影响报表收入）；学生的 `birthDate` 非法时只清空该字段，计入 `cleared`。缺整列（如 `schedules` 没有 `date`）仍会回滚并返回 500。

撤销一次还原：

```bash
curl -X POST -H "X-API-Key: <key>" -H "Content-Type: application/json" \
  http://localhost:8443/api/backup/restore \
  -d '{"version":1,"undoSnapshot":"<上一次还原返回的 preRestoreSnapshot>"}'
```

快照内容由服务端从磁盘读，请求体里的其它字段一律忽略，且不剔任何日期——撤销要回到原状。快照不存在或已被清理返回 404。

撤销本身不再写快照（它替掉的状态就是你刚还原的那份备份），所以撤销的响应不带 `preRestoreSnapshot`；源快照留在磁盘上，同一个 id 重复提交是幂等的。

### 汇总统计响应示例

```json
GET /api/schedules/summary?start=2026-05-01&end=2026-05-31

{
  "count": 12,
  "hours": 24.0,
  "revenue": 10800,
  "byClass": [
    {"classId": 1, "name": "高三甲", "subject": "数学", "grade": "高三",
     "isCompetition": false, "count": 8, "hours": 16, "revenue": 7200}
  ],
  "bySubject": [{"subject": "数学", "count": 8, "hours": 16, "revenue": 7200}],
  "byGrade":   [{"grade": "高三",  "count": 8, "hours": 16, "revenue": 7200}],
  "byMonth":   [{"month": "2026-05", "count": 12, "hours": 24.0, "revenue": 10800}]
}
```

收入计算公式：按排课日期匹配 `class_pricing` 中的对应版本定价，无匹配时使用班级当前定价。单条计算：`max(0, unitPrice × studentCount - discountAmount) × (durationBilling / 60)`（每节课的差价为负时按 0 计，例如还原的历史数据中优惠金额超过总额时）

## 项目结构

```
new_curriculum/
├── server/
│   ├── index.js                  # Express 入口，注册所有路由
│   ├── error-handler.js          # 统一 JSON 异常处理中间件
│   ├── db/
│   │   ├── schema.js             # Drizzle ORM 表定义
│   │   ├── index.js              # DB 连接、建表、迁移
│   │   └── seed.js               # 默认定价阶梯种子数据
│   ├── middleware/
│   │   └── auth.js               # JWT + API Key 双模式认证
│   ├── routes/
│   │   ├── auth.js               # 认证
│   │   ├── classes.js            # 班级（含学生子资源、定价历史子资源）
│   │   ├── students.js           # 学生
│   │   ├── schedules.js          # 排课（含 summary、export、free-slots、batch、range）
│   │   ├── semesters.js          # 学期
│   │   ├── holidays.js           # 节假日
│   │   ├── pricing-tiers.js      # 定价阶梯
│   │   ├── schedule-image.js     # PNG 图片生成（支持 theme/rowH/scale/highlight）
│   │   ├── audit-log.js          # 操作日志查询
│   │   ├── backup.js             # 全量备份与还原
│   │   ├── geocode.js            # 地理编码（AMap API 代理）
│   │   └── agent-help.js         # AI Agent 帮助文档
│   ├── validations/              # express-validator 校验规则
│   │   ├── handle.js             # 统一校验结果中间件
│   │   ├── dates.js              # 日期/时间校验工具
│   │   ├── numbers.js            # 数值与整数边界校验工具
│   │   ├── single-values.js      # 标量字段防数组校验
│   │   ├── auth.js               # 认证校验
│   │   ├── classes.js            # 班级校验
│   │   ├── students.js           # 学生校验
│   │   ├── schedules.js          # 排课校验
│   │   ├── semesters.js          # 学期校验
│   │   ├── holidays.js           # 节假日校验
│   │   └── pricing-tiers.js      # 定价阶梯校验
│   ├── __tests__/                # vitest 集成测试（supertest HTTP 测试 + 单元测试）
│   └── services/
│       ├── api-keys.js           # API Key SHA-256 摘要与掩码
│       ├── holiday-calendar.js   # 教师节假日日历统一规则
│       ├── holidays.js           # 节假日数据与查询
│       ├── holidays-data.js      # 内置节假日数据（2025-2026，仅已发布年份）
│       ├── browser.js            # Puppeteer 浏览器单例（复用）
│       ├── image-gen.js          # Puppeteer 周课表 PNG 渲染
│       ├── image-gen-monthly.js  # Puppeteer 月课表 PNG 渲染
│       ├── image-gen-yearly.js   # Puppeteer 年课表 PNG 渲染
│       ├── image-helpers.js      # 图片生成公共工具（主题检测、页面生命周期）
│       ├── schedule-helpers.js   # 排课业务逻辑（冲突检测、批量操作）
│       ├── colors.js             # 课程色块颜色计算
│       ├── geocode.js            # 地理编码服务（AMap REST API）
│       ├── report-cache.js       # 报表内存缓存（LRU，60s TTL）
│       └── audit.js              # 操作日志写入
├── src/                          # React 前端
│   ├── main.jsx                  # React 入口
│   ├── App.jsx                   # 路由、认证守卫
│   ├── api.js                    # 统一 fetch 封装（含 JWT 注入、排课缓存）
│   ├── index.css                 # 全局样式（Tailwind + 自定义动画）
│   ├── ErrorBoundary.jsx         # 错误边界
│   ├── components/               # 通用组件（Layout 布局、Toast、ConfirmDialog）
│   ├── hooks/                    # 自定义 Hooks（useSwipeNavigation, useSimpleSwipe）
│   ├── auth/                     # 登录 / 注册页
│   ├── classes/                  # 班级管理、学生管理
│   ├── schedule/                 # 周/月/年课表、排课弹窗、批量操作、导出
│   ├── pricing/                  # 阶梯定价管理
│   ├── reports/                  # 统计报表
│   ├── settings/                 # 设置（节假日、学科、API Key）
│   └── utils/                    # 颜色、常量、日期、节假日、排课、跨视图导航、下载工具
├── tests/                        # Playwright E2E 测试
├── deploy/
│   └── nginx-locations.conf      # Nginx 反向代理 location 配置示例
├── scripts/
│   ├── release.sh                # 构建打包脚本
│   └── user-manage.sh            # 用户管理脚本
├── vite.config.js                # Vite 构建配置
├── playwright.config.ts          # Playwright E2E 配置
├── index.html                    # SPA 入口 HTML
├── .env.example                  # 环境变量模板
└── README.md
```

## 数据库表

| 表 | 说明 |
|---|---|
| teachers | 教师账号，含 API Key、学科列表 |
| classes | 班级（软删除），含学科/年级/定价/地点 |
| students | 学生档案 |
| class_students | 学生-班级多对多关联 |
| schedules | 排课记录，含时间/地点/计费时长 |
| semesters | 学期定义，用于批量排课 |
| holidays | 法定节假日与调休记录 |
| pricing_tiers | 阶梯定价规则 |
| class_pricing | 班级定价历史，按生效日期版本化管理 |
| audit_log | 操作日志，记录增删改的前后数据 |

## 数据备份

**SQLite 在线备份（包含 WAL 中已提交的数据）：**
```bash
sqlite3 data/data.db ".backup 'data/data.db.backup.$(date +%Y%m%d)'"
```

**API 备份（含还原）：**
```bash
# 导出
curl -H "X-API-Key: <key>" http://localhost:8443/api/backup -o backup.json
# 还原
curl -X POST -H "X-API-Key: <key>" -H "Content-Type: application/json" \
  http://localhost:8443/api/backup/restore -d @backup.json
```

## License

MIT
