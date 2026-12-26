// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export function hoveredSourceOnTopOrder(sources, hoveredSource, enabled) {
  if (!enabled) {
    return sources;
  }

  const hoveredIndex = sources.indexOf(hoveredSource);
  if (hoveredIndex === -1 || hoveredIndex === sources.length - 1) {
    return sources;
  }

  const reorderedSources = [];
  for (let i = 0; i < sources.length; i++) {
    if (i !== hoveredIndex) {
      reorderedSources.push(sources[i]);
    }
  }
  reorderedSources.push(sources[hoveredIndex]);

  return reorderedSources;
}
