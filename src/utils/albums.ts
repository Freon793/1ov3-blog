/**
 * 相册照片计数 —— 首页统计与影像列表共用同一份求和逻辑。
 *
 * 为什么单独抽出来：posts 集合里既有相册（data.photos 非空）也有普通文字文章。
 * 直接把 posts.length 当照片数会把文字文章也算进去（2026-12 体检抓到的失真：
 * 首页显示 4 张照片，实际相册里有 8 张）。两边各写一遍 reduce 迟早会分叉，
 * 所以只留这一个口径。
 */
export function countPhotos(entries: { data: { photos?: unknown[] } }[]): number {
  return entries.reduce((n, e) => n + (e.data.photos?.length ?? 0), 0);
}
