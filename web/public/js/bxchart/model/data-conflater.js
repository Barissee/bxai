// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { CONFLATION_LEVELS, DPR_CONFLATION_THRESHOLD, MAX_CONFLATION_LEVEL } from './conflation/constants.js';
import { PlotRowValueIndex } from './plot-data.js';

export class DataConflater {
  _dataCache = new WeakMap();

  calculateConflationLevelWithSmoothing(barSpacing, devicePixelRatio, smoothingFactor) {
    const conflationThreshold = (DPR_CONFLATION_THRESHOLD / devicePixelRatio) * smoothingFactor;

    if (barSpacing >= conflationThreshold) {
      return 1;
    }

    // calculate conflation level as power of 2
    const ratio = conflationThreshold / barSpacing;
    const conflationLevel = Math.pow(2, Math.floor(Math.log2(ratio)));

    // ensure we don't exceed maximum conflation level
    return Math.min(conflationLevel, MAX_CONFLATION_LEVEL);
  }

  conflateByFactor(
    data,
    barsToMerge,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    if (data.length === 0 || barsToMerge <= 1) {
      return data;
    }

    const conflationLevel = this._normalizeConflationLevel(barsToMerge);
    if (conflationLevel <= 1) {
      return data;
    }

    const entry = this._getValidatedCacheEntry(data);

    let cachedRows = entry.levelResults.get(conflationLevel);
    if (cachedRows !== undefined) {
      return cachedRows;
    }

    cachedRows = this._buildRecursively(
      data,
      conflationLevel,
      customReducer,
      isCustomSeries,
      priceValueBuilder,
      entry.levelResults
    );

    entry.levelResults.set(conflationLevel, cachedRows);
    return cachedRows;
  }

  /**
   * Efficiently update the last conflated chunk when new data arrives.
   * This avoids rebuilding all chunks when just the last data point changes.
   */
  updateLastConflatedChunk(
    originalData,
    newLastRow,
    conflationLevel,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    if (conflationLevel < 1 || originalData.length === 0) {
      return originalData;
    }

    const entry = this._getValidatedCacheEntry(originalData);

    const cachedRows = entry.levelResults.get(conflationLevel);
    if (!cachedRows) {
      return this.conflateByFactor(originalData, conflationLevel, customReducer, isCustomSeries, priceValueBuilder);
    }

    const updatedRows = this._updateLastChunkInCache(
      originalData,
      newLastRow,
      conflationLevel,
      cachedRows,
      isCustomSeries,
      customReducer,
      priceValueBuilder
    );

    entry.levelResults.set(conflationLevel, updatedRows);
    return updatedRows;
  }

  _normalizeConflationLevel(barsToMerge) {
    if (barsToMerge <= 2) {
      return 2;
    }
    for (const level of CONFLATION_LEVELS) {
      if (barsToMerge <= level) {
        return level;
      }
    }
    return MAX_CONFLATION_LEVEL;
  }

  _getDataVersion(data) {
    if (data.length === 0) {
      return 0;
    }
    // Simple hash based on data length and first/last items
    const first = data[0];
    const last = data[data.length - 1];
    return data.length * 31 + first.index * 17 + last.index * 13;
  }

  /**
   * Build conflation recursively, reusing previous level results.
   */
  _buildRecursively(
    data,
    targetLevel,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder,
    levelResults = new Map()
  ) {
    if (targetLevel === 2) {
      return this._buildLevelFromOriginal(data, 2, customReducer, isCustomSeries, priceValueBuilder);
    }

    const prevLevel = targetLevel / 2;
    let prevData = levelResults.get(prevLevel);

    if (!prevData) {
      prevData = this._buildRecursively(
        data,
        prevLevel,
        customReducer,
        isCustomSeries,
        priceValueBuilder,
        levelResults
      );
      levelResults.set(prevLevel, prevData);
    }

    return this._buildLevelFromPrevious(prevData, customReducer, isCustomSeries, priceValueBuilder);
  }

  /**
   * Build a conflation level directly from original data (used for level 2).
   */
  _buildLevelFromOriginal(
    data,
    level,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    const chunks = this._buildChunksFromData(data, level, customReducer, isCustomSeries, priceValueBuilder);
    return this._chunksToSeriesPlotRows(chunks, isCustomSeries);
  }

  /**
   * Build a conflation level from the previous level's result.
   */
  _buildLevelFromPrevious(
    prevData,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    // Always merge 2 chunks from the previous level
    const chunks = this._buildChunksFromData(prevData, 2, customReducer, isCustomSeries, priceValueBuilder);
    return this._chunksToSeriesPlotRows(chunks, isCustomSeries);
  }

  _buildChunksFromData(
    data,
    mergeFactor,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    const chunks = [];
    for (let i = 0; i < data.length; i += mergeFactor) {
      const remaining = data.length - i;
      if (remaining >= mergeFactor) {
        const merged = this._mergeTwoRows(
          data[i],
          data[i + 1],
          customReducer,
          isCustomSeries,
          priceValueBuilder
        );
        merged.isRemainder = false;
        chunks.push(merged);
      } else {
        // remainder of 1 -> fold into previous chunk if possible
        if (chunks.length === 0) {
          chunks.push(this._plotRowToChunk(data[i], true));
        } else {
          const prev = chunks[chunks.length - 1];
          chunks[chunks.length - 1] = this._mergeChunkAndRow(
            prev,
            data[i],
            customReducer,
            isCustomSeries,
            priceValueBuilder
          );
        }
      }
    }
    return chunks;
  }

  _sumCount(a, b) {
    return (a ?? 1) + (b ?? 1);
  }

  _mergeTwoRows(
    a,
    b,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    if (!isCustomSeries || !customReducer || !priceValueBuilder) {
      const high = a.value[PlotRowValueIndex.High] > b.value[PlotRowValueIndex.High] ? a.value[PlotRowValueIndex.High] : b.value[PlotRowValueIndex.High];
      const low = a.value[PlotRowValueIndex.Low] < b.value[PlotRowValueIndex.Low] ? a.value[PlotRowValueIndex.Low] : b.value[PlotRowValueIndex.Low];
      return {
        startIndex: a.index,
        endIndex: b.index,
        startTime: a.time,
        endTime: b.time,
        open: a.value[PlotRowValueIndex.Open],
        high,
        low,
        close: b.value[PlotRowValueIndex.Close],
        originalDataCount: this._sumCount(a.originalDataCount, b.originalDataCount),
        conflatedData: undefined,
        isRemainder: false,
      };
    }
    const c1 = this._convertToContext(a, priceValueBuilder);
    const c2 = this._convertToContext(b, priceValueBuilder);
    const aggregated = customReducer(c1, c2);
    const prices = priceValueBuilder(aggregated);
    const p = prices.length ? prices[prices.length - 1] : 0;
    return {
      startIndex: a.index,
      endIndex: b.index,
      startTime: a.time,
      endTime: b.time,
      open: a.value[PlotRowValueIndex.Open],
      high: Math.max(a.value[PlotRowValueIndex.High], p),
      low: Math.min(a.value[PlotRowValueIndex.Low], p),
      close: p,
      originalDataCount: this._sumCount(a.originalDataCount, b.originalDataCount),
      conflatedData: aggregated,
      isRemainder: false,
    };
  }

  _mergeChunkAndRow(
    chunk,
    row,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    if (!isCustomSeries || !customReducer || !priceValueBuilder) {
      return {
        startIndex: chunk.startIndex,
        endIndex: row.index,
        startTime: chunk.startTime,
        endTime: row.time,
        open: chunk.open,
        high: chunk.high > row.value[PlotRowValueIndex.High] ? chunk.high : row.value[PlotRowValueIndex.High],
        low: chunk.low < row.value[PlotRowValueIndex.Low] ? chunk.low : row.value[PlotRowValueIndex.Low],
        close: row.value[PlotRowValueIndex.Close],
        originalDataCount: chunk.originalDataCount + (row.originalDataCount ?? 1),
        conflatedData: chunk.conflatedData,
        isRemainder: false,
      };
    }
    const prevAgg = chunk.conflatedData;
    const ctx = this._convertToContext(row, priceValueBuilder);

    // if prevAgg is missing (e.g single-item remainder chunk)
    // treat the row as the first aggregate seed to avoid calling builder on undefined.
    const prevCtx = prevAgg
      ? {
        data: prevAgg,
        index: chunk.startIndex,
        originalTime: chunk.startTime,
        time: chunk.startTime,
        priceValues: priceValueBuilder(prevAgg),
      }
      : null;

    const aggregated = prevCtx ? customReducer(prevCtx, ctx) : (ctx.data);
    const prices = prevCtx ? priceValueBuilder(aggregated) : ctx.priceValues;
    const p = prices.length ? prices[prices.length - 1] : 0;
    return {
      startIndex: chunk.startIndex,
      endIndex: row.index,
      startTime: chunk.startTime,
      endTime: row.time,
      open: chunk.open,
      high: Math.max(chunk.high, p),
      low: Math.min(chunk.low, p),
      close: p,
      originalDataCount: chunk.originalDataCount + (row.originalDataCount ?? 1),
      conflatedData: aggregated,
      isRemainder: false,
    };
  }

  // fold [start, end) with override at overrideIndex
  _mergeRangeWithOverride(
    data,
    start,
    end,
    overrideIndex,
    overrideRow,
    customReducer,
    isCustomSeries = false,
    priceValueBuilder
  ) {
    const first = (start === overrideIndex) ? overrideRow : data[start];
    if (end - start === 1) {
      return this._plotRowToChunk(first, true);
    }

    const second = (start + 1 === overrideIndex) ? overrideRow : data[start + 1];
    let chunk = this._mergeTwoRows(first, second, customReducer, isCustomSeries, priceValueBuilder);

    for (let i = start + 2; i < end; i++) {
      const row = (i === overrideIndex) ? overrideRow : data[i];
      chunk = this._mergeChunkAndRow(chunk, row, customReducer, isCustomSeries, priceValueBuilder);
    }

    return chunk;
  }

  _convertToContext(
    item,
    priceValueBuilder
  ) {
    const itemData = item.data ?? {};
    return {
      data: item.data,
      index: item.index,
      originalTime: item.originalTime,
      time: item.time,
      priceValues: priceValueBuilder(itemData),
    };
  }

  _chunkToSeriesPlotRow(chunk, isCustomSeries = false) {
    const isCustom = isCustomSeries === true;
    const hasCustomData = !!chunk.conflatedData;

    const base = {
      index: chunk.startIndex,
      time: chunk.startTime,
      originalTime: chunk.startTime,
      value: [
        isCustom ? chunk.close : chunk.open,
        chunk.high,
        chunk.low,
        chunk.close,
      ],
      originalDataCount: chunk.originalDataCount,
    };

    const data =
      isCustom
        ? (hasCustomData ? chunk.conflatedData : { time: chunk.startTime })
        : undefined;

    return {
      ...base,
      data,
    };
  }

  _chunksToSeriesPlotRows(
    chunks,
    isCustomSeries = false
  ) {
    return chunks.map((chunk) => this._chunkToSeriesPlotRow(chunk, isCustomSeries));
  }

  /**
   * Update only the last chunk in cached conflated data efficiently.
   */
  _updateLastChunkInCache(
    originalData,
    newLastRow,
    conflationLevel,
    cachedRows,
    isCustomSeries = false,
    customReducer,
    priceValueBuilder
  ) {
    if (cachedRows.length === 0) {
      return cachedRows;
    }

    const lastOriginalIndex = originalData.length - 1;
    const chunkStartIndex = Math.floor(lastOriginalIndex / conflationLevel) * conflationLevel;
    const chunkEndIndex = Math.min(chunkStartIndex + conflationLevel, originalData.length);

    if (chunkEndIndex - chunkStartIndex < conflationLevel && originalData.length > conflationLevel) {
      // we must allocate a new array here to do a full rebuild.
      const newOriginalData = originalData.slice();
      newOriginalData[newOriginalData.length - 1] = newLastRow;
      return this.conflateByFactor(newOriginalData, conflationLevel, customReducer, isCustomSeries, priceValueBuilder);
    }

    const lastChunkIndex = Math.floor((lastOriginalIndex - 1) / conflationLevel);
    const newChunkIndex = Math.floor(lastOriginalIndex / conflationLevel);

    if (lastChunkIndex === newChunkIndex || cachedRows.length === 1) {
      // Data length is within the same chunk OR it's the only chunk
      const actualEndIndex = Math.min(chunkStartIndex + conflationLevel, originalData.length);
      const count = actualEndIndex - chunkStartIndex;
      if (count <= 0) {
        // This can happen if originalData.length was 0, though we guard at the top.
        return cachedRows;
      }

      const mergedChunk = count === 1
        ? this._plotRowToChunk((chunkStartIndex === lastOriginalIndex) ? newLastRow : originalData[chunkStartIndex], /* isRemainder*/ true)
        : this._mergeRangeWithOverride(
          originalData, chunkStartIndex, actualEndIndex,
          lastOriginalIndex, newLastRow,
          customReducer, isCustomSeries, priceValueBuilder
        );

      // in-place update of the cached result: avoid allocating a new array
      cachedRows[cachedRows.length - 1] = this._chunkToSeriesPlotRow(mergedChunk, isCustomSeries);
      return cachedRows;
    } else {
      // update affects chunk structure
      // we must allocate a new array here to do a full rebuild.
      const newOriginalData = originalData.slice();
      newOriginalData[newOriginalData.length - 1] = newLastRow;
      return this.conflateByFactor(newOriginalData, conflationLevel, customReducer, isCustomSeries, priceValueBuilder);
    }
  }

  _plotRowToChunk(item, isRemainder = false) {
    const chunk = {
      startIndex: item.index,
      endIndex: item.index,
      startTime: item.time,
      endTime: item.time,
      open: item.value[PlotRowValueIndex.Open],
      high: item.value[PlotRowValueIndex.High],
      low: item.value[PlotRowValueIndex.Low],
      close: item.value[PlotRowValueIndex.Close],
      originalDataCount: item.originalDataCount ?? 1,
      conflatedData: item.data,
      isRemainder: isRemainder,
    };

    return chunk;
  }

  _getValidatedCacheEntry(data) {
    const entry = this._ensureCacheEntry(data);
    const dataVersion = this._getDataVersion(data);

    if (entry.version !== dataVersion) {
      entry.levelResults.clear();
      entry.version = dataVersion;
    }
    return entry;
  }

  _ensureCacheEntry(data) {
    let entry = this._dataCache.get(data);
    if (entry === undefined) {
      entry = {
        version: this._getDataVersion(data),
        levelResults: new Map(),
      };
      this._dataCache.set(data, entry);
    }
    return entry;
  }
}
