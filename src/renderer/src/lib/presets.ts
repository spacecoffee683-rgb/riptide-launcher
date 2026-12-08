import type { Bookmark } from '../../../shared/types'

export function defaultBookmarks(): Bookmark[] {
  return [
    { id: 'wiki', name: 'Minecraft Wiki', url: 'https://zh.minecraft.wiki/', description: '中文方块百科与版本资料', emoji: '📖', color: '#4cc9f0' },
    { id: 'namemc', name: 'NameMC', url: 'https://namemc.com/', description: '查询正版皮肤、名称与 UUID', emoji: '🪪', color: '#8b5cf6' },
    { id: 'curseforge', name: 'CurseForge', url: 'https://www.curseforge.com/minecraft', description: '模组、整合包与资源', emoji: '🔥', color: '#f97316' },
    { id: 'modrinth', name: 'Modrinth', url: 'https://modrinth.com/', description: '开源模组与整合包社区', emoji: '🧩', color: '#22c55e' },
    { id: 'chunkbase', name: 'Chunkbase 种子地图', url: 'https://www.chunkbase.com/apps/seed-map', description: '查看种子中的结构与生物群系', emoji: '🗺️', color: '#fbbf24' },
    { id: 'littleskin', name: 'LittleSkin 皮肤站', url: 'https://littleskin.cn/', description: '外置登录与皮肤托管', emoji: '🎨', color: '#ec4899' },
    { id: 'pcl', name: 'PCL2 仓库', url: 'https://github.com/Meloong-Git/PCL', description: 'Plain Craft Launcher 2', emoji: '🚀', color: '#38bdf8' },
    { id: 'axolotl', name: '美西螈启动器', url: 'https://github.com/Axolotl-Launcher/Axolotl', description: 'Axolotl Launcher', emoji: '🦎', color: '#a3e635' },
  ]
}
