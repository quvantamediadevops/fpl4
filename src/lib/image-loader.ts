export default function imageLoader({ src, width }: { src: string; width: number }): string {
  if (/^\/api\/(victory-cup\/)?photos\//.test(src)) return `${src}?w=${width}`;
  return src;
}
