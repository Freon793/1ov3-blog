# 官网线上 CSS 规格提取（机器化，非目测）

来源文件：ak/css_0.css (44KB)、ak/css_1.css (105KB)、endfield/css_0.css (98KB)、endfield/css_1.css (7KB)、endfield/css_2.css (1KB)、endfield/css_3.css (98KB)、endfield/css_4.css (16KB)、endfield/css_5.css (0KB)、endfield/css_6.css (84KB)、endfield/css_7.css (21KB)、endfield/css_8.css (34KB)
总样本：509KB 生产 CSS

## 1. 颜色频次（归一化后，Top 40）

| 值 | 出现次数 |
|---|---|
| `#000000` | 174 |
| `#ffffff` | 166 |
| `#191919` | 85 |
| `#000000 (a=0)` | 75 |
| `#fffa00` | 57 |
| `#18d1ff` | 42 |
| `#000000 (a=.5)` | 28 |
| `#d9d9d9` | 22 |
| `#999999` | 20 |
| `#ffffff (a=.3)` | 16 |
| `#35373c` | 15 |
| `#1d1f20` | 14 |
| `#ffffff (a=.5)` | 14 |
| `#cccccc` | 14 |
| `#585858` | 13 |
| `#e5e5e5` | 13 |
| `#666666` | 12 |
| `#f2f2f2` | 12 |
| `#ffffff (a=0)` | 11 |
| `#242424` | 11 |
| `#ababab` | 10 |
| `#333333` | 9 |
| `#e6e6e6` | 9 |
| `#fafafa` | 9 |
| `#424242` | 9 |
| `#00ffa2` | 9 |
| `#000000 (a=.8)` | 8 |
| `#b3b3b3` | 8 |
| `#b2b2b2` | 7 |
| `#f0f0f0` | 7 |
| `#888888` | 7 |
| `#000000 (a=.6)` | 6 |
| `#2e2e2e` | 6 |
| `#ff1aac` | 6 |
| `#fff000` | 6 |
| `#6d6d6d (a=.5)` | 6 |
| `#bfbfbf` | 6 |
| `#fdfd1f` | 6 |
| `#19d1ff` | 5 |
| `#ffffff (a=.75)` | 5 |

### 1b. 实色板（剔除带 alpha 的）Top 30

| 值 | 出现次数 |
|---|---|
| `#000000` | 174 |
| `#ffffff` | 166 |
| `#191919` | 85 |
| `#fffa00` | 57 |
| `#18d1ff` | 42 |
| `#d9d9d9` | 22 |
| `#999999` | 20 |
| `#35373c` | 15 |
| `#1d1f20` | 14 |
| `#cccccc` | 14 |
| `#585858` | 13 |
| `#e5e5e5` | 13 |
| `#666666` | 12 |
| `#f2f2f2` | 12 |
| `#242424` | 11 |
| `#ababab` | 10 |
| `#333333` | 9 |
| `#e6e6e6` | 9 |
| `#fafafa` | 9 |
| `#424242` | 9 |
| `#00ffa2` | 9 |
| `#b3b3b3` | 8 |
| `#b2b2b2` | 7 |
| `#f0f0f0` | 7 |
| `#888888` | 7 |
| `#2e2e2e` | 6 |
| `#ff1aac` | 6 |
| `#fff000` | 6 |
| `#bfbfbf` | 6 |
| `#fdfd1f` | 6 |

## 2. 字体

### font-family 出现频次

| 值 | 出现次数 |
|---|---|
| `sansmedium` | 38 |
| `sourcehansans-bold` | 24 |
| `sansregular` | 23 |
| `bender-bold` | 20 |
| `gilroy-medium` | 20 |
| `oswald-medium` | 18 |
| `novecentosanswide-bold` | 16 |
| `novecentosanswide-medium` | 15 |
| `sourcehansans-regular` | 11 |
| `novecentosanswide-demibold` | 11 |
| `bender-regular` | 11 |
| `sourcehansans-medium` | 9 |
| `sansbold` | 8 |
| `sans-serif` | 7 |
| `gilroy-light` | 6 |
| `segoe ui` | 3 |
| `roboto` | 3 |
| `helvetica neue` | 3 |
| `arial` | 3 |
| `pingfang sc` | 3 |
| `pingfang tc` | 3 |
| `microsoft yahei` | 3 |
| `microsoft jhenghei` | 3 |
| `hiragino sans gb` | 3 |
| `hiragino kaku gothic pro` | 3 |
| `yu gothic ui` | 3 |
| `meiryo` | 3 |
| `apple sd gothic neo` | 3 |
| `malgun gothic` | 3 |
| `leelawadee ui` | 3 |
| `thonburi` | 3 |
| `noto sans` | 3 |
| `spacegrotesk` | 3 |
| `swiper-icons` | 2 |
| `oswald-demibold` | 2 |
| `novecentosanswide-ultrabold` | 2 |
| `sourcehansans-heavy` | 2 |
| `sansblack` | 2 |
| `harmonyos_sans_sc_bold` | 1 |
| `proteststrike-regular` | 1 |

### @font-face 声明

| family | weight | format |
|---|---|---|
| swiper-icons | 400 | ? |
| Bender-Regular | ? | woff2 |
| Bender-Bold | ? | woff2 |
| Oswald-Medium | ? | woff2 |
| Oswald-DemiBold | ? | woff2 |
| Novecentosanswide-Medium | ? | woff2 |
| Novecentosanswide-DemiBold | ? | woff2 |
| Novecentosanswide-Bold | ? | woff2 |
| Novecentosanswide-UltraBold | ? | woff2 |
| SourceHanSans-Regular | ? | woff2 |
| SourceHanSans-Bold | ? | woff2 |
| SourceHanSans-Heavy | ? | woff2 |
| SourceHanSans-Medium | ? | woff2 |
| ProtestStrike-Regular | 400 | woff2 |
| Roboto-Regular | 400 | woff2 |
| Roboto-Black | 400 | woff2 |
| Gilroy-Light | 400 | woff2 |
| Novecentosanswide-Bold | 400 | woff2 |
| Novecentosanswide-DemiBold | 400 | woff2 |
| Novecentosanswide-Medium | 400 | woff2 |
| Gilroy-Medium | 400 | woff2 |
| Gilroy-ExtraBold | 400 | woff2 |
| SpaceGrotesk | 400 | woff2 |
| swiper-icons | 400 | ? |

## 3. 字号 / 字距 / 行高

### font-size

| 值 | 出现次数 |
|---|---|
| `1.25rem` | 46 |
| `.875rem` | 32 |
| `1.125rem` | 32 |
| `1.5rem` | 29 |
| `1.875rem` | 21 |
| `2.5rem` | 20 |
| `2rem` | 19 |
| `1rem` | 18 |
| `2.25rem` | 16 |
| `1.375rem` | 15 |
| `3rem` | 14 |
| `.75rem` | 12 |
| `1.75rem` | 11 |
| `1.625rem` | 10 |
| `7rem` | 10 |
| `3.75rem` | 7 |
| `.9em` | 6 |
| `.75em` | 6 |
| `.8em` | 6 |
| `.625rem` | 5 |
| `4.5rem` | 5 |
| `1.2rem` | 3 |
| `1.3125rem` | 3 |
| `3.125rem` | 3 |
| `3.5rem` | 3 |
| `1.5625rem` | 3 |
| `4.875rem` | 3 |
| `.375rem` | 2 |
| `4.0540540541vw` | 2 |
| `2.5945945946vw` | 2 |
| `2.375rem` | 2 |
| `3.375rem` | 2 |
| `2.125rem` | 2 |
| `4.375rem` | 2 |
| `3.25rem` | 2 |

### letter-spacing

| 值 | 出现次数 |
|---|---|
| `-.05em` | 11 |
| `-.02em` | 10 |
| `-.03em` | 10 |
| `0` | 4 |
| `1px` | 3 |
| `2px` | 3 |
| `-1px` | 3 |
| `-.04em` | 2 |
| `-.08em` | 2 |
| `.5em` | 1 |
| `.1em` | 1 |
| `-.58rem` | 1 |
| `1rem` | 1 |
| `-.083rem` | 1 |
| `.08em` | 1 |
| `-.06em` | 1 |
| `-.625rem` | 1 |
| `.05em` | 1 |
| `-.1em` | 1 |

### line-height

| 值 | 出现次数 |
|---|---|
| `1` | 76 |
| `1.6` | 8 |
| `1.4` | 6 |
| `1.25` | 5 |
| `1.5` | 4 |
| `1.25rem` | 3 |
| `3rem` | 3 |
| `1.8` | 3 |
| `2rem` | 3 |
| `5.625rem` | 2 |
| `2.25rem` | 2 |
| `.58` | 2 |
| `2.375rem` | 2 |
| `.55` | 1 |
| `.75` | 1 |
| `2.5rem` | 1 |
| `5.125rem` | 1 |
| `4.1875rem` | 1 |
| `1.2` | 1 |
| `4.375rem` | 1 |

## 4. 动效

### 时长分布（transition + animation）

| 值 | 出现次数 |
|---|---|
| `.3s` | 215 |
| `.2s` | 72 |
| `.6s` | 35 |
| `1s` | 25 |
| `.4s` | 7 |
| `1s  (animation)` | 7 |
| `.5s` | 3 |
| `.6s  (animation)` | 3 |
| `1.6s  (animation)` | 3 |
| `.8s` | 2 |
| `1.5s  (animation)` | 2 |
| `2s  (animation)` | 2 |
| `2s` | 1 |
| `.05s` | 1 |
| `1.4s` | 1 |
| `10s  (animation)` | 1 |
| `.5s  (animation)` | 1 |

### 缓动函数

| 值 | 出现次数 |
|---|---|
| `ease` | 64 |
| `ease-in-out` | 15 |
| `ease-out` | 6 |
| `linear` | 3 |

### transition-timing-function / animation-timing-function

| 值 | 出现次数 |
|---|---|
| `var(--swiper-wrapper-transition-timing-function,initial)` | 2 |
| `linear` | 1 |

### 被 transition 的属性

| 值 | 出现次数 |
|---|---|
| `opacity` | 91 |
| `transform` | 71 |
| `color` | 51 |
| `background-color` | 49 |
| `visibility` | 21 |
| `width` | 9 |
| `-webkit-clip-path` | 6 |
| `clip-path` | 6 |
| `border-color` | 5 |
| `height` | 5 |
| `top` | 3 |
| `border-radius` | 3 |
| `bottom` | 2 |
| `left` | 2 |
| `right` | 2 |
| `box-shadow` | 2 |
| `filter` | 1 |

### @keyframes 数量：20

- `swiper-preloader-spin`
- `_affc9204`
- `_c27e7a22`
- `_e0716b08`
- `_3e4d5ba2`
- `_1381d70c`
- `_3ba08937`
- `RollingContent_carousel__Yi3KP`
- `__03-gameplay_flashing__wp7NK`
- `__04-finalpage_flashing__w5gJk`
- `ScrollViewer_scrollTipMove__4X_XG`
- `ScrollViewer_scrollBreathing__ijjPq`
- `OrigQuery_rotate__o1MMK`
- `__00-Loading_fadeIn__CDcQn`
- `h5-cn_scrollTipMove__uvZzG`
- `h5-oversea_scrollTipMove__ObqWD`
- `__05-Gameplay_flashing__W8_Z1`
- `__08-AIC_flashing__pEebW`
- `__09-Calendar_downloadBgBreath__9_Ko0`

## 5. 几何

### transform 函数频次

| 值 | 出现次数 |
|---|---|
| `translatex` | 88 |
| `translatey` | 81 |
| `d` | 81 |
| `scale` | 55 |
| `rotate` | 50 |
| `translate` | 31 |
| `translatez` | 12 |
| `scalex` | 6 |
| `calc` | 6 |
| `scaley` | 2 |
| `rotatey` | 1 |
| `skewx` | 1 |

### border-radius（决定"方舟式直角"程度）

| 值 | 出现次数 |
|---|---|
| `50%` | 27 |
| `.25rem` | 22 |
| `4px` | 8 |
| `2px` | 6 |
| `.75rem` | 4 |
| `.5rem` | 4 |
| `8px` | 4 |
| `0` | 4 |
| `2.625rem` | 4 |
| `.375rem` | 3 |
| `.3125rem` | 3 |
| `.1875rem` | 3 |
| `6px` | 3 |
| `.4375rem` | 3 |
| `var(--swiper-scrollbar-border-radius,10px)` | 2 |
| `1rem` | 2 |
| `2.25rem` | 2 |
| `2.3125rem` | 2 |
| `2.8125rem` | 2 |
| `3.375rem` | 2 |

### clip-path 出现次数：8

| 值 | 出现次数 |
|---|---|
| `polygon(0 0,100% 0,100% 100%,0 100%)` | 10 |
| `polygon(0 0,1000% 0,1000% 100%,0 100%)` | 2 |
| `polygon(0 0,25% 0,25% 100%,0 100%)` | 2 |
| `polygon(0 20%,100% 50%,0 80%,0 80%)` | 2 |
| `polygon(0 0,0 0,0 100%,0 100%)` | 2 |
| `polygon(calc(50% - 22rem + 3.75rem) 0,calc(50% + 32.625rem + 3.75rem) 0,calc(50% + 32.625rem + 3.75rem) 100%,calc(50% - 22rem + 3.75rem) 100%)` | 2 |
| `polygon(0 0,100% 0,100% calc(100% + 3rem),0 calc(100% + 3rem))` | 2 |
| `polygon(0 0,8.125rem 0,8.125rem 100%,0 100%)` | 2 |

### 1px solid 描边出现次数：35

### 1px 描边的颜色

| 值 | 出现次数 |
|---|---|
| `#ffffff (a=.5)` | 5 |
| `#565656` | 3 |
| `#e7e7e7` | 3 |
| `#d9d9d9` | 3 |
| `#ffffff (a=.3)` | 2 |
| `#ffffff` | 2 |
| `#8d8d8d` | 2 |
| `#e5e5e5` | 2 |
| `#cccccc` | 2 |
| `transparent` | 1 |
| `#e0e0e0 (a=.5)` | 1 |
| `#00d9c5 (a=.5)` | 1 |
| `#c8eb21 (a=.5)` | 1 |
| `#000000` | 1 |
| `#403c3b` | 1 |
| `#515151 (a=.5)` | 1 |
| `#f0f0f0 (a=.3)` | 1 |
| `#191919` | 1 |
| `#999999` | 1 |
| `#8f8f8f` | 1 |

## 6. 层与效果

### z-index

| 值 | 出现次数 |
|---|---|
| `1` | 24 |
| `2` | 14 |
| `4` | 7 |
| `10` | 5 |
| `0` | 5 |
| `50` | 4 |
| `3` | 4 |
| `24` | 3 |
| `7` | 3 |
| `100` | 3 |
| `5` | 2 |
| `70` | 2 |
| `23` | 1 |
| `22` | 1 |
| `6` | 1 |
| `1000` | 1 |
| `2000` | 1 |
| `-1` | 1 |
| `200` | 1 |
| `90` | 1 |

### filter 函数

| 值 | 出现次数 |
|---|---|
| `drop-shadow` | 21 |
| `blur` | 8 |
| `brightness` | 7 |
| `rgba` | 6 |
| `invert` | 4 |
| `rgb` | 4 |
| `grayscale` | 2 |
| `contrast` | 2 |
| `url` | 2 |

### mix-blend-mode

| 值 | 出现次数 |
|---|---|
| `overlay` | 6 |
| `difference` | 1 |
| `multiply` | 1 |

### mask 用法

| 值 | 出现次数 |
|---|---|
| `linear-gradient（边缘淡出）` | 58 |
| `其他` | 8 |
| `url()（位图遮罩）` | 2 |

### 渐变类型

| 值 | 出现次数 |
|---|---|
| `linear-gradient` | 75 |
| `repeating-linear-gradient` | 5 |

### box-shadow

| 值 | 出现次数 |
|---|---|
| `0 0 .625rem rgba(2,2,2,.3)` | 4 |
| `0 0 10px #fff000` | 2 |
| `0 0 1rem hsla(0,0%,100%,.8)` | 2 |
| `0 0 .5rem rgba(0,0,0,.25)` | 2 |
| `0 .75rem .5rem rgba(0,0,0,.5)` | 1 |
| `0 0 .75rem rgba(0,0,0,.4)` | 1 |
| `0 0 .75rem rgba(0,0,0,.25)` | 1 |
| `0 0 .5rem rgba(38,38,38,.5)` | 1 |
| `0 0 1rem rgba(0,0,0,.1)` | 1 |
| `0 0 2rem rgba(0,0,0,.3)` | 1 |

### text-shadow

| 值 | 出现次数 |
|---|---|
| `0 0 .5rem #000` | 3 |
| `0 0 .25rem #fff,0 0 .5rem #fff,0 0 .75rem #fff` | 3 |
| `0 0 1em #000,0 0 1em #000` | 2 |
| `0 0 8px rgba(0,0,0,.5)` | 2 |
| `0 0 4px #000` | 2 |
| `0 0 .5rem #000,0 0 .5rem #000` | 1 |
| `0 0 4px #000,0 0 4px #000` | 1 |
| `0 0 8px #000` | 1 |
| `0 0 1rem hsla(0,0%,100%,.5),0 0 1rem hsla(0,0%,100%,.35),0 0 1.25rem hsla(0,0%,100%,.2)` | 1 |

## 7. 布局常量（rem）

### width

| 值 | 出现次数 |
|---|---|
| `4.5rem` | 21 |
| `2rem` | 21 |
| `1rem` | 19 |
| `3rem` | 16 |
| `4rem` | 14 |
| `5rem` | 13 |
| `20rem` | 12 |
| `.5rem` | 11 |
| `.75rem` | 10 |
| `2.625rem` | 10 |
| `.375rem` | 10 |
| `1.5rem` | 9 |
| `2.5rem` | 8 |
| `6rem` | 8 |
| `1.25rem` | 8 |
| `50rem` | 8 |
| `3.75rem` | 8 |
| `1.125rem` | 8 |
| `8.25rem` | 8 |
| `10.375rem` | 8 |
| `2.75rem` | 7 |
| `2.25rem` | 7 |
| `17.25rem` | 7 |
| `7.5rem` | 7 |
| `5.25rem` | 7 |

### height

| 值 | 出现次数 |
|---|---|
| `3.75rem` | 23 |
| `4.5rem` | 19 |
| `2.25rem` | 18 |
| `4rem` | 16 |
| `2rem` | 15 |
| `3rem` | 14 |
| `.375rem` | 12 |
| `5.5rem` | 11 |
| `.5rem` | 11 |
| `5.625rem` | 11 |
| `7.5rem` | 10 |
| `1.5rem` | 10 |
| `6rem` | 10 |
| `5.25rem` | 10 |
| `2.5rem` | 9 |
| `1.75rem` | 9 |
| `1rem` | 9 |
| `1.25rem` | 8 |
| `8rem` | 7 |
| `6.75rem` | 7 |
| `2.375rem` | 7 |
| `3.25rem` | 7 |
| `90rem` | 7 |
| `5rem` | 6 |
| `11.25rem` | 6 |

### top

| 值 | 出现次数 |
|---|---|
| `1rem` | 28 |
| `.5rem` | 26 |
| `1.5rem` | 24 |
| `2rem` | 20 |
| `1.25rem` | 19 |
| `9.375rem` | 18 |
| `.75rem` | 16 |
| `2.5rem` | 15 |
| `2.25rem` | 8 |
| `3.5rem` | 7 |
| `18.0625rem` | 7 |
| `1.125rem` | 6 |
| `3.75rem` | 6 |
| `9.5rem` | 6 |
| `-.25rem` | 6 |

### bottom

| 值 | 出现次数 |
|---|---|
| `11.25rem` | 17 |
| `2rem` | 9 |
| `3.75rem` | 8 |
| `3rem` | 8 |
| `1rem` | 8 |
| `12rem` | 8 |
| `5.625rem` | 7 |
| `.25rem` | 6 |
| `.75rem` | 6 |
| `.625rem` | 6 |
| `2.5rem` | 5 |
| `6.75rem` | 4 |
| `.5rem` | 4 |
| `1.25rem` | 4 |
| `4.0625rem` | 4 |

### left

| 值 | 出现次数 |
|---|---|
| `2rem` | 22 |
| `1.5rem` | 18 |
| `.75rem` | 15 |
| `1rem` | 13 |
| `4.5rem` | 13 |
| `2.25rem` | 12 |
| `9rem` | 11 |
| `.875rem` | 11 |
| `1.75rem` | 10 |
| `.5rem` | 9 |
| `.9375rem` | 9 |
| `2.5rem` | 8 |
| `4.25rem` | 7 |
| `-.5rem` | 7 |
| `.625rem` | 7 |

### right

| 值 | 出现次数 |
|---|---|
| `5.75rem` | 24 |
| `1rem` | 11 |
| `.5rem` | 11 |
| `2rem` | 8 |
| `3rem` | 8 |
| `14.75rem` | 8 |
| `1.5625rem` | 8 |
| `.75rem` | 7 |
| `1.25rem` | 7 |
| `1.5rem` | 7 |
| `1.125rem` | 7 |
| `6.75rem` | 5 |
| `1.75rem` | 5 |
| `-.25rem` | 5 |
| `3.0625rem` | 5 |

## 8. 媒体查询

| 值 | 出现次数 |
|---|---|
| `(orientation:portrait)` | 684 |
| `(orientation:landscape)` | 112 |
| `(any-hover:hover)` | 78 |
| `(orientation:portrait)and (orientation:portrait)` | 3 |

## 9. CSS 自定义属性

| 值 | 出现次数 |
|---|---|
| `--swiper-theme-color: #007aff` | 2 |
| `--swiper-preloader-color: #fff` | 2 |
| `--swiper-preloader-color: #000` | 2 |

## 10. animation-play-state

| 值 | 出现次数 |
|---|---|
| `paused` | 3 |
| `running` | 2 |