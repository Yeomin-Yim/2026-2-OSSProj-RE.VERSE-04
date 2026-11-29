# 로고 PNG 의 흰 배경 잔여 제거 (판단기록 D025)
#  1) 흰 덩어리 중 문서 아이콘(R 안) 만 남기고, 궤도 안쪽·o·d 구멍에 갇힌 흰 배경은 투명으로
#  2) 윤곽 1~3px 의 흰색 섞임을 풀어서(가장 가까운 안쪽 색 + 흰색 섞인 비율만큼 알파 감소) 테두리를 없앤다
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

src, dst = sys.argv[1], sys.argv[2]
im = np.array(Image.open(src).convert("RGBA")).astype(float)
rgb, a = im[..., :3], im[..., 3] / 255.0
W = np.array([255.0, 255.0, 255.0])

white = (a > 0.78) & (rgb.min(-1) > 200)
lab, n = ndimage.label(white)
sizes = ndimage.sum(np.ones_like(a), lab, range(1, n + 1))
doc = np.zeros_like(white)
for i, sz in enumerate(sizes, 1):
    ys, xs = np.where(lab == i)
    if sz > 1000 and xs.min() > 120 and xs.max() < 300:  # R 안의 문서 아이콘
        doc |= lab == i
# 문서 아이콘 가장자리(파랑과 섞인 띠)도 문서로 본다
doc_zone = ndimage.binary_dilation(doc, iterations=2)

# 1) 문서가 아닌 흰 덩어리 → 투명
trapped = white & ~doc_zone
trapped = ndimage.binary_dilation(trapped, iterations=1) & (rgb.min(-1) > 170) & ~doc_zone
a[trapped] = 0

# 2) 테두리 흰색 섞임 풀기
transparent = a < 0.04
solid = (a > 0.97) & ~transparent & ((rgb.min(-1) < 200) | doc_zone)
core = solid & ~ndimage.binary_dilation(transparent, iterations=3)
# 안쪽 색: 가장 가까운 core 픽셀
_, (iy, ix) = ndimage.distance_transform_edt(~core, return_indices=True)
C = rgb[iy, ix]
edge = (~core) & (a > 0) & ~doc_zone & (ndimage.distance_transform_edt(~transparent) <= 4)
den = (W - C)
den_sq = (den ** 2).sum(-1)
t = np.where(den_sq > 1, ((rgb - C) * den).sum(-1) / np.maximum(den_sq, 1), 0)
t = np.clip(t, 0, 1)
new_a = a * (1 - t)
rgb[edge] = C[edge]
a[edge] = new_a[edge]
# 아주 옅게 남은 점 정리
a[a < 0.06] = 0

out = np.dstack([np.clip(rgb, 0, 255), np.clip(a * 255, 0, 255)]).astype(np.uint8)
Image.fromarray(out, "RGBA").save(dst, optimize=True)
print("trapped px", int(trapped.sum()), "edge px", int(edge.sum()))
