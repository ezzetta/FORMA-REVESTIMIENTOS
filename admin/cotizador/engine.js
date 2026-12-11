(function (root) {
  const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  function catalog(rows) {
    if (!rows.some(row => row[2] === 'Producto' && row[3] === 'Unidad sin IVA' && row[10] === 'Caja con IVA')) {
      throw new Error('El archivo debe incluir la hoja Lista rápida del cotizador, con sus encabezados.');
    }
    const header = rows.findIndex(row => row[2] === 'Producto');
    return rows.slice(header + 1).filter(row => typeof row[2] === 'string' && row[2].trim()).map((row, index) => {
      const name = row[2].trim().replace(/\s*\n\s*/g, ' · ');
      const presentation = String(row[7] ?? '');
      const pack = presentation.match(/(?:caja|pack)\s*(?:de|[×x])?\s*(\d+)/i);
      const count = pack ? Number(pack[1]) : 1;
      const sale = /caja/i.test(presentation) ? 'Caja' : /pack/i.test(presentation) ? 'Pack' : /rollo/i.test(presentation) ? 'Rollo' : 'Unidad';
      const measure = String(row[8] ?? '');
      const coverage = measure.match(/Rinde:\s*([\d.,]+)\s*(m²|ml)(?:\s|$)/u);
      const yieldPerPiece = coverage ? Number(coverage[1].replace(',', '.')) : null;
      const pieceNet = number(row[3]), pieceGross = number(row[4]);
      const isPack = sale === 'Caja' || sale === 'Pack';
      const saleNet = sale === 'Caja' ? number(row[11]) : pieceNet !== null ? pieceNet * count : null;
      const saleGross = sale === 'Caja' ? number(row[10]) : pieceGross !== null ? pieceGross * count : null;
      const issues = [];
      if (row[13]) issues.push(String(row[13]));
      if (!saleGross || saleNet === null || saleNet <= 0 || saleGross < saleNet || (isPack && !pack)) issues.push('Revisar precio y presentación de venta.');
      if (sale === 'Caja' && saleGross && pieceGross && Math.abs(saleGross - count * pieceGross) > 0.02) issues.push('El importe de caja difiere de unidades × precio unitario. Se usa el importe de caja de la lista.');
      const coverageUnit = coverage?.[2] ?? null;
      if (!coverageUnit && /rinde sin informar/i.test(measure)) issues.push('Falta rendimiento para computar por superficie.');
      const id = JSON.stringify([name, row[9] || '', row[12] || '']);
      return {id, index, name, surface:row[0] || 'Otro', quality:row[1] || '', colors:row[9] || '', measure, sale, count, validPack:!isPack || Boolean(pack),
        pieceNet, pieceGross, saleNet, saleGross, areaNet:number(row[5]), areaGross:number(row[6]),
        coverageUnit, yieldPerPiece, issues};
    });
  }
  function calculate(product, {mode, quantity, length, width, waste = 0, discount = 0}) {
    if (!product.validPack || !product.saleNet || !product.saleGross || product.saleGross < product.saleNet || product.count < 1) throw new Error('La presentación o el precio requieren revisión.');
    const requested = mode === 'room' ? length * width : mode === 'linear' ? length : quantity;
    if (!Number.isFinite(requested) || requested <= 0 || (mode === 'room' && !(length > 0 && width > 0))) throw new Error('Ingresá una cantidad o medidas mayores que cero.');
    if (!(waste >= 0 && waste <= 100 && discount >= 0 && discount <= 100)) throw new Error('La merma y el descuento deben estar entre 0% y 100%.');
    const targetUnit = mode === 'room' || mode === 'area' ? 'm²' : mode === 'linear' ? 'ml' : null;
    const saleYield = product.yieldPerPiece > 0 ? product.yieldPerPiece * product.count : null;
    if (targetUnit && (!saleYield || targetUnit !== product.coverageUnit)) throw new Error(`Falta un rendimiento confirmado en ${targetUnit} para este producto.`);
    const needed = targetUnit ? requested * (1 + waste / 100) : requested;
    const ratio = targetUnit ? needed / saleYield : mode === 'piece' ? needed / product.count : needed;
    const count = Math.max(1, Math.ceil(ratio - Math.min(1e-10, Number.EPSILON * Math.max(1, ratio) * 4)));
    const netBefore = round(count * product.saleNet);
    const net = round(count * product.saleNet * (1 - discount / 100));
    const gross = round(count * product.saleGross * (1 - discount / 100));
    return {mode, requested, targetUnit, needed, count, coverage:saleYield ? count * saleYield : null,
      netBefore, net, gross, tax:round(gross - net), discountValue:round(netBefore - net), discount, waste:targetUnit ? waste : 0};
  }
  function quoteTotals(results, manualNetAmounts = [], taxRate = 0.21) {
    if (!Array.isArray(results) || !Array.isArray(manualNetAmounts) || !(taxRate >= 0)) throw new Error('No se pudieron calcular los totales del presupuesto.');
    const totals = results.reduce((out,result) => {
      for (const field of ['net','gross','tax','discountValue']) out[field] += number(result?.[field]) ?? 0;
      return out;
    },{net:0,gross:0,tax:0,discountValue:0});
    for (const amount of manualNetAmounts) {
      const net = number(amount);
      if (!(net > 0)) continue;
      const gross = round(net * (1 + taxRate));
      totals.net += net;
      totals.gross += gross;
      totals.tax += round(gross - net);
    }
    return Object.fromEntries(Object.entries(totals).map(([field,value]) => [field,round(value)]));
  }
  function quotePrice(product, result, displayMode = 'total') {
    if (displayMode === 'exact') {
      let quantity, netUnit, grossUnit, unit;
      if (result?.targetUnit) {
        quantity = number(result.needed);
        netUnit = number(product?.areaNet) ?? (number(product?.pieceNet) !== null && number(product?.yieldPerPiece) > 0 ? product.pieceNet / product.yieldPerPiece : null);
        grossUnit = number(product?.areaGross) ?? (number(product?.pieceGross) !== null && number(product?.yieldPerPiece) > 0 ? product.pieceGross / product.yieldPerPiece : null);
        unit = result.targetUnit;
      } else if (result?.mode === 'piece') {
        quantity = number(result.requested);
        netUnit = number(product?.pieceNet);
        grossUnit = number(product?.pieceGross);
        unit = product?.sale === 'Rollo' ? 'rollo' : 'pieza';
      } else {
        quantity = number(result?.requested);
        netUnit = number(product?.saleNet);
        grossUnit = number(product?.saleGross);
        unit = product?.sale?.toLowerCase() || 'presentación';
      }
      if (quantity !== null && quantity > 0 && netUnit !== null) {
        const discount = number(result?.discount) ?? 0;
        const factor = 1 - discount / 100;
        const netBefore = round(quantity * netUnit);
        const net = round(netBefore * factor);
        const taxRatio = number(result?.net) > 0 && number(result?.gross) !== null ? result.gross / result.net : 1.21;
        const gross = round(quantity * (grossUnit ?? netUnit * taxRatio) * factor);
        return {mode:'exact',netBefore,net,gross,tax:round(gross-net),discountValue:round(netBefore-net),unit,quantity};
      }
    }
    if (displayMode === 'unit' && number(product?.pieceNet) !== null) {
      return {mode:'unit',net:product.pieceNet,unit:product.sale === 'Rollo' ? 'rollo' : 'pieza'};
    }
    if (displayMode === 'area' && number(product?.areaNet) !== null) {
      return {mode:'area',net:product.areaNet,unit:product.coverageUnit || 'm² / ml'};
    }
    return {mode:'total',net:number(result?.net),gross:number(result?.gross),tax:number(result?.tax),discountValue:number(result?.discountValue) ?? 0,unit:null};
  }
  root.VitaEngine = {catalog, calculate, quoteTotals, quotePrice, round};
  if (typeof module !== 'undefined') module.exports = root.VitaEngine;
})(globalThis);
