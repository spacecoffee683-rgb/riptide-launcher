// 构建期注入的应用级配置（由 scripts/build.mjs 通过 esbuild define 写入）
// 微软登录 Client ID：优先使用用户在设置中填写的值，留空时回退到此内置值。
export const BUILT_IN_MS_CLIENT_ID: string = (process.env.RIPTIDE_MS_CLIENT_ID ?? '').trim()
export const HAS_BUILT_IN_MS_CLIENT_ID = BUILT_IN_MS_CLIENT_ID.length > 0
