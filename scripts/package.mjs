// 免安装 Windows 打包：直接复用 node_modules/electron/dist，无需联网下载 Electron
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { createPackage } from '@electron/asar'

const root = resolve(import.meta.dirname, '..')
const sourceDist = resolve(root, 'node_modules/electron/dist')
const outRoot = resolve(root, 'release')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const productSlug = String(pkg.productName ?? pkg.name).replace(/\s+/g, '')
const appDir = join(outRoot, `${productSlug}-win32-x64`)
const resourcesApp = join(appDir, 'resources', 'app')
const asarPath = join(appDir, 'resources', 'app.asar')

if (!existsSync(resolve(root, 'dist/main/index.js'))) {
  console.error('[package] 请先运行 npm run build')
  process.exit(1)
}
if (!existsSync(sourceDist)) {
  console.error('[package] 未找到 node_modules/electron/dist，请先 npm install')
  process.exit(1)
}

console.log('[package] 复制 Electron 运行时…')
rmSync(appDir, { recursive: true, force: true })
mkdirSync(appDir, { recursive: true })
cpSync(sourceDist, appDir, { recursive: true })
rmSync(join(appDir, 'resources', 'default_app.asar'), { force: true })

// 重命名主程序
const exeSource = join(appDir, 'electron.exe')
const exeTarget = join(appDir, `${productSlug}.exe`)
if (existsSync(exeSource)) renameSync(exeSource, exeTarget)

console.log('[package] 写入应用文件…')
mkdirSync(resourcesApp, { recursive: true })
const appPackage = {
  name: pkg.name,
  productName: pkg.productName,
  version: pkg.version,
  description: pkg.description,
  main: 'dist/main/index.js',
  author: pkg.author,
  license: pkg.license,
}
writeFileSync(join(resourcesApp, 'package.json'), JSON.stringify(appPackage, null, 2), 'utf8')
cpSync(resolve(root, 'dist'), join(resourcesApp, 'dist'), { recursive: true })
if (existsSync(resolve(root, 'assets'))) cpSync(resolve(root, 'assets'), join(resourcesApp, 'assets'), { recursive: true })
writeFileSync(join(resourcesApp, 'README.md'), readFileSync(resolve(root, 'README.md'), 'utf8'), 'utf8')

console.log('[package] 生成 app.asar…')
await createPackage(resourcesApp, asarPath)
rmSync(resourcesApp, { recursive: true, force: true })

// 写入启动说明
writeFileSync(
  join(appDir, '启动说明.txt'),
  [
    'Riptide · 激流启动器',
    '',
    `双击 ${productSlug}.exe 即可运行（免安装）。`,
    '首次启动会自动扫描本机已有的 .minecraft 目录并导入版本。',
    '配置、实例与日志保存在：%APPDATA%\\Riptide',
    '',
    '系统要求：Windows 10/11 x64。',
    '',
  ].join('\r\n'),
  'utf8',
)

const size = statSize(appDir)
console.log('[package] 完成：', exeTarget)
console.log('[package] 运行时大小约', Math.round(size / 1024 / 1024), 'MB')

function statSize(dir) {
  let total = 0
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name)
      if (entry.isDirectory()) walk(p)
      else total += statSync(p).size
    }
  }
  walk(dir)
  return total
}
