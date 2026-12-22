export interface GameAssets {
  bg: HTMLImageElement;
  key: HTMLImageElement;
  compass: HTMLImageElement;
  star: HTMLImageElement;
  tent: HTMLImageElement;
  ready: boolean;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = src;
  });
}

export async function loadAssets(): Promise<GameAssets> {
  const [bg, key, compass, star, tent] = await Promise.all([
    loadImg('assets/backgrounds/carnival_bg.png'),
    loadImg('assets/sprites/geometry_key.png'),
    loadImg('assets/sprites/hint_compass.png'),
    loadImg('assets/sprites/star_badge.png'),
    loadImg('assets/sprites/carnival_tent.png'),
  ]);
  return { bg, key, compass, star, tent, ready: true };
}
