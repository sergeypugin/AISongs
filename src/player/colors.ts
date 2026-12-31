// Фон окна плеера: усреднённые цвета верхней и нижней полосы обложки
// (по 40% высоты, сетка 10x10); приглушение к тёмной базе делает CSS
// через color-mix. Переменные кладутся на <html>: их видит один
// плавающий элемент плеера.

let token = 0;

export function applyCoverColors(src: string): void {
  const current = ++token;
  const img = new Image();
  img.onload = function () {
    // token отбрасывает запоздалый onload обложки предыдущего трека
    if (current !== token) return;
    const grid = 10;
    const canvas = document.createElement("canvas");
    canvas.width = grid;
    canvas.height = grid;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, grid, grid);
    const data = ctx.getImageData(0, 0, grid, grid).data;
    document.documentElement.style.setProperty("--player-img-top", averageRows(data, grid, 0, 4));
    document.documentElement.style.setProperty("--player-img-bottom", averageRows(data, grid, 6, 10));
  };
  // битая обложка: сброс переменных возвращает цвета к fallback --brown из CSS
  img.onerror = function () {
    // token отбрасывает запоздалый onerror обложки предыдущего трека
    if (current !== token) return;
    document.documentElement.style.removeProperty("--player-img-top");
    document.documentElement.style.removeProperty("--player-img-bottom");
  };
  img.src = src;
}

function averageRows(data: Uint8ClampedArray, grid: number, from: number, to: number): string {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let y = from; y < to; y++) {
    for (let x = 0; x < grid; x++) {
      const i = (y * grid + x) * 4;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count++;
    }
  }
  return "rgb(" + Math.round(r / count) + ", " + Math.round(g / count) + ", " + Math.round(b / count) + ")";
}
