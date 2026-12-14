import dayjs from 'dayjs';

// Helper tính lưu kho cho 1 dòng khi in báo cáo lịch sử
function computeRowStorageForReport(item, filterType, freeDays, rate) {
  const t = (item.type || '').toUpperCase();
  const qty = Number(item.so_luong) || 0;
  const net = Number(item.net) || 1;
  const lineNet = Number(item.tong_net) || (qty * net);
  const fDays = Number(freeDays ?? 15) || 0;
  const sRate = Number(rate ?? 18) || 0;

  if (t === 'OUT' || t === 'XUẤT') {
    if (typeof item.storage_days === 'number') {
      const days = item.storage_days;
      const chargeable = typeof item.chargeable_days === 'number'
        ? item.chargeable_days
        : Math.max(0, days - fDays);
      const fee = typeof item.storage_fee === 'number'
        ? item.storage_fee
        : Math.round(chargeable * lineNet * sRate);
      return { hasStorage: true, days, chargeable, fee };
    }
    if (item.import_date && item.date) {
      const days = Math.max(0, dayjs(item.date).startOf('day').diff(dayjs(item.import_date).startOf('day'), 'day'));
      const chargeable = Math.max(0, days - fDays);
      const fee = Math.round(chargeable * lineNet * sRate);
      return { hasStorage: true, days, chargeable, fee };
    }
    return { hasStorage: false, days: null, chargeable: 0, fee: 0 };
  }

  if (filterType === 'STOCK' && item.date) {
    const days = Math.max(0, dayjs().startOf('day').diff(dayjs(item.date).startOf('day'), 'day'));
    const chargeable = Math.max(0, days - fDays);
    const fee = Math.round(chargeable * lineNet * sRate);
    return { hasStorage: true, days, chargeable, fee };
  }

  return { hasStorage: false, days: null, chargeable: 0, fee: 0 };
}

// =========================================================================
// 1. HÀM IN BÁO CÁO TỔNG HỢP / LỊCH SỬ / TỒN KHO
// =========================================================================
export const printReportHistory = ({
  filterType,
  dateRange,
  transactions,
  filteredData,
  freeStorageDays = 15,
  storageRate = 18,
  totalStorageFee: passedStorageFee,
}) => {
  if (!filteredData || filteredData.length === 0) {
    alert('Không có dữ liệu để in báo cáo!');
    return;
  }

  const showStorageCols = filterType === 'OUT' || filterType === 'STOCK';

  let totalQty = 0;
  let totalNetWeight = 0;
  let totalPrice = 0;
  let computedStorageFee = 0;

  const rowsHtml = filteredData.map((item, index) => {
    const t = (item.type || '').toUpperCase();
    const qty = Number(item.so_luong) || 0;
    const net = Number(item.net) || 1;
    const price = Number(item.price) || 0;
    const tongNet = Number(item.tong_net) || (Math.round(qty * net * 100) / 100);
    const lineAmount = qty * net * price;

    let displayQty = qty;
    let displayTongNet = tongNet;

    if (t === 'ADJUST_OUT') {
      displayQty = -qty;
      displayTongNet = -tongNet;
      totalQty -= qty;
      totalNetWeight -= tongNet;
      totalPrice -= lineAmount;
    } else {
      totalQty += qty;
      totalNetWeight += tongNet;
      totalPrice += lineAmount;
    }

    const st = computeRowStorageForReport(item, filterType, freeStorageDays, storageRate);
    if (showStorageCols && st.hasStorage) {
      computedStorageFee += st.fee;
    }

    let typeLabel = item.type;
    let typeColor = '#000';
    if (t === 'IN' || t === 'NHẬP') { typeLabel = 'Nhập'; typeColor = '#389e0d'; }
    else if (t === 'OUT' || t === 'XUẤT') { typeLabel = 'Xuất'; typeColor = '#096dd9'; }
    else if (t === 'ADJUST_IN') { typeLabel = 'Đ/C Tăng'; typeColor = '#08979c'; }
    else if (t === 'ADJUST_OUT') { typeLabel = 'Đ/C Giảm'; typeColor = '#d4380d'; }
    else if (t === 'STOCK') { typeLabel = 'Tồn Kho'; typeColor = '#d46b08'; }

    const storageCellsHtml = showStorageCols ? `
      <td style="text-align: center;">
        ${st.hasStorage
          ? `<b>${st.days}d</b><div style="font-size:10px;color:${st.chargeable > 0 ? '#cf1322' : '#389e0d'};">${st.chargeable > 0 ? `Tính ${st.chargeable}d` : 'Free'}</div>`
          : '-'
        }
      </td>
      <td style="text-align: right; font-weight: bold; color: ${st.fee > 0 ? '#cf1322' : '#888'};">
        ${st.hasStorage ? `${st.fee.toLocaleString()} đ` : '-'}
      </td>
    ` : '';

    return `
      <tr>
        <td style="text-align: center;">${index + 1}</td>
        <td style="text-align: center;">${item.date || ''}</td>
        <td>${item.so_phieu || ''}</td>
        <td style="text-align: center; color: ${typeColor}; font-weight: bold;">${typeLabel}</td>
        <td><b>${item.product_name || ''}</b></td>
        <td>${item.position_name || item.customer_name || item.receiver_name || '-'}</td>
        <td style="text-align: right; font-weight: bold; ${t === 'ADJUST_OUT' ? 'color: #d4380d;' : ''}">
          ${displayQty > 0 && t === 'ADJUST_IN' ? '+' : ''}${displayQty.toLocaleString()} ${item.dvt ? `(${item.dvt})` : ''}
        </td>
        <td style="text-align: right;">${net > 0 ? net.toLocaleString() : '-'}</td>
        <td style="text-align: right; font-weight: bold; color: #13c2c2;">${displayTongNet !== 0 ? displayTongNet.toLocaleString() : '-'}</td>
        <td style="text-align: right;">${price > 0 ? price.toLocaleString() + ' đ' : '-'}</td>
        <td style="text-align: right; font-weight: bold; ${t === 'ADJUST_OUT' ? 'color: #d4380d;' : ''}">
          ${lineAmount > 0 ? (t === 'ADJUST_OUT' ? '-' : '') + lineAmount.toLocaleString() + ' đ' : '-'}
        </td>
        ${storageCellsHtml}
        <td>${item.note || ''}</td>
      </tr>
    `;
  }).join('');

  const finalStorageFee = typeof passedStorageFee === 'number' ? passedStorageFee : Math.round(computedStorageFee);

  let reportTitle = 'BÁO CÁO GIAO DỊCH KHO';
  if (filterType === 'IN') reportTitle = 'BÁO CÁO NHẬP KHO & ĐIỀU CHỈNH';
  else if (filterType === 'OUT') reportTitle = 'BÁO CÁO XUẤT KHO';
  else if (filterType === 'STOCK') reportTitle = 'BÁO CÁO TỒN KHO THỰC TẾ';

  const dateRangeStr = dateRange && dateRange[0] && dateRange[1]
    ? `Từ ngày: <b>${dayjs(dateRange[0]).format('YYYY-MM-DD')}</b> &nbsp;&nbsp;|&nbsp;&nbsp; Đến ngày: <b>${dayjs(dateRange[1]).format('YYYY-MM-DD')}</b>`
    : `Thời gian in: <b>${dayjs().format('YYYY-MM-DD HH:mm')}</b>`;

  const storageInfoLine = showStorageCols
    ? `<div style="margin-top:4px;font-size:12px;color:#555;">Cấu hình lưu kho: Miễn phí <b>${freeStorageDays}</b> ngày | Đơn giá <b>${Number(storageRate || 0).toLocaleString()}</b> đ/kg/ngày</div>`
    : '';

  const storageHeadersHtml = showStorageCols ? `
    <th style="width: 68px;">Ngày Lưu</th>
    <th style="width: 85px;">Phí Lưu Kho</th>
  ` : '';

  const storageFooterCellsHtml = showStorageCols ? `
    <td></td>
    <td style="text-align: right; color: #cf1322; font-size: 12px;">${finalStorageFee.toLocaleString()} đ</td>
  ` : '';

  const storageSummaryRowHtml = showStorageCols ? `
    <tr style="background-color: #fff2f0; font-weight: bold;">
      <td colspan="11" style="text-align: right; padding-right: 10px; color: #cf1322;">
        TỔNG TIỀN LƯU KHO (Free ${freeStorageDays} ngày | Giá ${Number(storageRate || 0).toLocaleString()} đ/kg/ngày):
      </td>
      <td colspan="3" style="text-align: left; color: #cf1322; font-size: 13px;">
        ${finalStorageFee.toLocaleString()} đ
      </td>
    </tr>
  ` : '';

  const printWindow = window.open('', '_blank');
  printWindow.document.write(`
    <html>
      <head>
        <title>${reportTitle}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 20px; color: #333; font-size: 13px; }
          .header { text-align: center; margin-bottom: 20px; }
          .header h2 { margin: 0 0 5px 0; text-transform: uppercase; color: #1f1f1f; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th, td { border: 1px solid #ccc; padding: 6px 7px; font-size: 11.5px; }
          th { background-color: #f2f2f2; text-align: center; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>${reportTitle}</h2>
          <div>${dateRangeStr}</div>
          ${storageInfoLine}
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 30px;">TT</th>
              <th style="width: 75px;">Ngày</th>
              <th style="width: 75px;">Số Phiếu</th>
              <th style="width: 65px;">Loại</th>
              <th>Tên Sản Phẩm</th>
              <th>Đối tác / Vị trí</th>
              <th style="width: 80px;">Số Lượng</th>
              <th style="width: 55px;">Net (kg)</th>
              <th style="width: 80px;">Tổng Net (kg)</th>
              <th style="width: 75px;">Đơn Giá</th>
              <th style="width: 95px;">Thành Tiền</th>
              ${storageHeadersHtml}
              <th>Ghi Chú</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="background-color: #fafafa; font-weight: bold;">
              <td colspan="6" style="text-align: right; padding-right: 10px;">TỔNG CỘNG THỰC TẾ:</td>
              <td style="text-align: right; color: #389e0d; font-size: 12px;">${totalQty.toLocaleString()}</td>
              <td></td>
              <td style="text-align: right; color: #13c2c2; font-size: 12px;">${Math.round(totalNetWeight * 100) / 100} kg</td>
              <td></td>
              <td style="text-align: right; color: #d4380d; font-size: 12px;">${totalPrice.toLocaleString()} đ</td>
              ${storageFooterCellsHtml}
              <td></td>
            </tr>
            ${storageSummaryRowHtml}
          </tfoot>
        </table>
        <div style="display: flex; justify-content: space-between; margin-top: 40px; text-align: center;">
          <div style="width: 200px;"><b>Người Lập Biểu</b><br><br><br><br>...........................</div>
          <div style="width: 200px;"><b>Thủ Kho</b><br><br><br><br>...........................</div>
          <div style="width: 200px;"><b>Kế Toán Trưởng</b><br><br><br><br>...........................</div>
        </div>
        <script>window.onload = function() { window.print(); };</script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

// =========================================================================
// 2. HÀM XUẤT EXCEL TỔNG HỢP / LỊCH SỬ / TỒN KHO
// =========================================================================
export const exportExcelReportHistory = ({
  filterType,
  filteredData,
  freeStorageDays = 15,
  storageRate = 18,
  totalStorageFee: passedStorageFee,
}) => {
  if (!filteredData || filteredData.length === 0) {
    alert('Không có dữ liệu để xuất Excel!');
    return;
  }

  const showStorageCols = filterType === 'OUT' || filterType === 'STOCK';
  let computedStorageFee = 0;

  let csvContent = '\uFEFF';
  csvContent += showStorageCols
    ? 'STT,Ngày,Số Phiếu,Loại,Tên Sản Phẩm,Đối Tác / Vị Trí,Số Lượng,ĐVT,Net (kg),Tổng Net (kg),Đơn Giá,Thành Tiền,Ngày Lưu,Ngày Tính Phí,Phí Lưu Kho,Ghi Chú\n'
    : 'STT,Ngày,Số Phiếu,Loại,Tên Sản Phẩm,Đối Tác / Vị Trí,Số Lượng,ĐVT,Net (kg),Tổng Net (kg),Đơn Giá,Thành Tiền,Ghi Chú\n';

  filteredData.forEach((item, index) => {
    const t = (item.type || '').toUpperCase();
    const qty = Number(item.so_luong) || 0;
    const net = Number(item.net) || 1;
    const price = Number(item.price) || 0;
    const isAdjustOut = t === 'ADJUST_OUT';

    const finalQty = isAdjustOut ? -qty : qty;
    const finalTongNet = Math.round(finalQty * net * 100) / 100;
    const totalAmount = finalQty * net * price;

    const st = computeRowStorageForReport(item, filterType, freeStorageDays, storageRate);
    if (showStorageCols && st.hasStorage) {
      computedStorageFee += st.fee;
    }

    const row = [
      index + 1,
      `"${item.date || ''}"`,
      `"${item.so_phieu || ''}"`,
      `"${item.type || ''}"`,
      `"${(item.product_name || '').replace(/"/g, '""')}"`,
      `"${(item.position_name || item.customer_name || item.receiver_name || '').replace(/"/g, '""')}"`,
      finalQty,
      `"${item.dvt || 'Thùng'}"`,
      net,
      finalTongNet,
      price,
      totalAmount,
    ];

    if (showStorageCols) {
      row.push(
        st.hasStorage ? st.days : '',
        st.hasStorage ? st.chargeable : '',
        st.hasStorage ? st.fee : ''
      );
    }

    row.push(`"${(item.note || '').replace(/"/g, '""')}"`);
    csvContent += row.join(',') + '\n';
  });

  if (showStorageCols) {
    const finalStorageFee = typeof passedStorageFee === 'number' ? passedStorageFee : Math.round(computedStorageFee);
    csvContent += `\n"Tổng tiền lưu kho (Free ${freeStorageDays} ngày | Giá ${Number(storageRate || 0).toLocaleString()} đ/kg/ngày)",${finalStorageFee}\n`;
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Bao_Cao_Kho_${dayjs().format('YYYYMMDD_HHmmss')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// =========================================================================
// 3. HÀM IN PHIẾU NHẬP KHO CHI TIẾT
// =========================================================================
export const printPhieuNhap = (ticketInfo, items) => {
  if (!items || items.length === 0) {
    alert('Không có dữ liệu hàng hóa để in phiếu nhập!');
    return;
  }

  let totalQty = 0;
  let totalNetWeight = 0;
  let totalPrice = 0;

  const rowsHtml = items.map((item, index) => {
    const qty = Number(item.so_luong) || 0;
    const net = Number(item.net) || 1;
    const price = Number(item.price) || 0;
    const tongNet = Math.round(qty * net * 100) / 100;
    const amount = qty * net * price;

    totalQty += qty;
    totalNetWeight += tongNet;
    totalPrice += amount;

    return `
      <tr>
        <td style="text-align: center;">${index + 1}</td>
        <td><b>${item.product_name || ''}</b></td>
        <td style="text-align: center;">${item.dvt || 'Thùng'}</td>
        <td style="text-align: center;">${item.position_name || item.pos || '-'}</td>
        <td style="text-align: right; font-weight: bold;">${qty.toLocaleString()}</td>
        <td style="text-align: right;">${net > 0 ? net.toLocaleString() : '-'}</td>
        <td style="text-align: right; font-weight: bold; color: #13c2c2;">${tongNet > 0 ? tongNet.toLocaleString() : '-'}</td>
        <td style="text-align: right;">${price > 0 ? price.toLocaleString() + ' đ' : '-'}</td>
        <td style="text-align: right; font-weight: bold;">${amount > 0 ? amount.toLocaleString() + ' đ' : '-'}</td>
        <td>${item.note || ''}</td>
      </tr>
    `;
  }).join('');

  const printWindow = window.open('', '_blank');
  printWindow.document.write(`
    <html>
      <head>
        <title>PHIẾU NHẬP KHO - ${ticketInfo?.so_phieu || ''}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 25px; color: #333; font-size: 13px; }
          .header { text-align: center; margin-bottom: 20px; }
          .header h2 { margin: 0 0 5px 0; text-transform: uppercase; }
          .meta { display: flex; justify-content: space-between; margin-bottom: 15px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th, td { border: 1px solid #ccc; padding: 7px 8px; font-size: 12px; }
          th { background-color: #f2f2f2; text-align: center; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>PHIẾU NHẬP KHO</h2>
          <div>Số phiếu: <b>${ticketInfo?.so_phieu || ''}</b> | Ngày: <b>${ticketInfo?.date || dayjs().format('YYYY-MM-DD')}</b></div>
        </div>
        <div class="meta">
          <div>Nhà cung cấp / Đối tác: <b>${ticketInfo?.customer_name || 'Khách lẻ'}</b></div>
          <div>Biển số xe: <b>${ticketInfo?.vehicle || '-'}</b></div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 35px;">STT</th>
              <th>Tên Hàng Hóa / Sản Phẩm</th>
              <th style="width: 60px;">ĐVT</th>
              <th style="width: 80px;">Vị Trí</th>
              <th style="width: 80px;">Số Lượng</th>
              <th style="width: 60px;">Net (kg)</th>
              <th style="width: 85px;">Tổng Net (kg)</th>
              <th style="width: 80px;">Đơn Giá</th>
              <th style="width: 105px;">Thành Tiền</th>
              <th>Ghi Chú</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="font-weight: bold; background-color: #fafafa;">
              <td colspan="4" style="text-align: right;">TỔNG CỘNG:</td>
              <td style="text-align: right; color: #389e0d;">${totalQty.toLocaleString()}</td>
              <td></td>
              <td style="text-align: right; color: #13c2c2;">${Math.round(totalNetWeight * 100) / 100} kg</td>
              <td></td>
              <td style="text-align: right; color: #d4380d;">${totalPrice.toLocaleString()} đ</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <div style="display: flex; justify-content: space-between; margin-top: 40px; text-align: center;">
          <div style="width: 200px;"><b>Người Giao Hàng</b><br><br><br><br>...........................</div>
          <div style="width: 200px;"><b>Thủ Kho</b><br><br><br><br>...........................</div>
          <div style="width: 200px;"><b>Kế Toán</b><br><br><br><br>...........................</div>
        </div>
        <script>window.onload = function() { window.print(); };</script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

// =========================================================================
// 4. HÀM XUẤT EXCEL PHIẾU NHẬP KHO
// =========================================================================
export const exportExcelPhieuNhap = (ticketInfo, items) => {
  if (!items || items.length === 0) {
    alert('Không có dữ liệu hàng hóa để xuất Excel!');
    return;
  }

  let csvContent = '\uFEFF';
  csvContent += `PHIẾU NHẬP KHO: ${ticketInfo?.so_phieu || ''}\n`;
  csvContent += `Ngày: ${ticketInfo?.date || ''} | Đối tác: ${ticketInfo?.customer_name || ''} | Xe: ${ticketInfo?.vehicle || '-'}\n\n`;
  csvContent += 'STT,Tên Sản Phẩm,ĐVT,Vị Trí,Số Lượng,Net (kg),Tổng Net (kg),Đơn Giá,Thành Tiền,Ghi Chú\n';

  items.forEach((item, index) => {
    const qty = Number(item.so_luong) || 0;
    const net = Number(item.net) || 1;
    const price = Number(item.price) || 0;
    const tongNet = Math.round(qty * net * 100) / 100;
    const totalAmount = qty * net * price;

    const row = [
      index + 1,
      `"${(item.product_name || '').replace(/"/g, '""')}"`,
      `"${item.dvt || 'Thùng'}"`,
      `"${(item.position_name || item.pos || '').replace(/"/g, '""')}"`,
      qty,
      net,
      tongNet,
      price,
      totalAmount,
      `"${(item.note || '').replace(/"/g, '""')}"`,
    ];
    csvContent += row.join(',') + '\n';
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Phieu_Nhap_${ticketInfo?.so_phieu || dayjs().format('YYYYMMDD')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// Chuẩn hóa input cho hàm in/xuất Phiếu Xuất (hỗ trợ cả 1 object savedData lẫn (ticketInfo, items))
function normalizeExportPayload(ticketOrPayload, maybeItems) {
  if (Array.isArray(maybeItems)) {
    return {
      meta: ticketOrPayload || {},
      items: maybeItems,
      totalStorageFee: Number(ticketOrPayload?.totalStorageFee || 0),
      freeDays: Number(ticketOrPayload?.freeDays ?? 15),
      storageRate: Number(ticketOrPayload?.storageRate ?? 18),
    };
  }
  const payload = ticketOrPayload || {};
  return {
    meta: {
      so_phieu: payload.soPhieu || payload.so_phieu || '',
      date: payload.ngayGiaoDich || payload.date || dayjs().format('YYYY-MM-DD'),
      receiver_name: payload.nguoiNhan || payload.receiver_name || '',
      vehicle: payload.soXe || payload.vehicle || '-',
    },
    items: Array.isArray(payload.items) ? payload.items : [],
    totalStorageFee: Number(payload.totalStorageFee || 0),
    freeDays: Number(payload.freeDays ?? 15),
    storageRate: Number(payload.storageRate ?? 18),
  };
}

// =========================================================================
// 5. HÀM IN PHIẾU XUẤT KHO CHI TIẾT
// =========================================================================
export const printPhieuXuat = (ticketOrPayload, maybeItems) => {
  const { meta, items, totalStorageFee, freeDays, storageRate } = normalizeExportPayload(ticketOrPayload, maybeItems);

  if (!items || items.length === 0) {
    alert('Không có dữ liệu hàng hóa để in phiếu xuất!');
    return;
  }

  let totalQty = 0;
  let totalNetWeight = 0;
  let totalPrice = 0;
  let rowStorageSum = 0;

  const rowsHtml = items.map((item, index) => {
    const qty = Number(item.so_luong) || 0;
    const net = Number(item.net) || 1;
    const price = Number(item.price) || 0;
    const tongNet = Number(item.tong_net) || (Math.round(qty * net * 100) / 100);
    const amount = qty * net * price;
    const rowFee = Number(item.storageFee || 0);

    totalQty += qty;
    totalNetWeight += tongNet;
    totalPrice += amount;
    rowStorageSum += rowFee;

    const daysText = typeof item.storageDays === 'number'
      ? `${item.storageDays}d (${item.chargeableDays || 0}d)`
      : '-';

    return `
      <tr>
        <td style="text-align: center;">${index + 1}</td>
        <td><b>${item.product_name || ''}</b></td>
        <td style="text-align: center;">${item.dvt || 'Thùng'}</td>
        <td style="text-align: center;">${item.position_name || item.pos || '-'}</td>
        <td style="text-align: right; font-weight: bold;">${qty.toLocaleString()}</td>
        <td style="text-align: right;">${net > 0 ? net.toLocaleString() : '-'}</td>
        <td style="text-align: right; font-weight: bold; color: #13c2c2;">${tongNet > 0 ? tongNet.toLocaleString() : '-'}</td>
        <td style="text-align: right;">${price > 0 ? price.toLocaleString() + ' đ' : '-'}</td>
        <td style="text-align: right; font-weight: bold;">${amount > 0 ? amount.toLocaleString() + ' đ' : '-'}</td>
        <td style="text-align: center;">${daysText}</td>
        <td style="text-align: right; font-weight: bold; color: ${rowFee > 0 ? '#cf1322' : '#888'};">${rowFee > 0 ? rowFee.toLocaleString() + ' đ' : '0 đ'}</td>
        <td>${item.note || ''}</td>
      </tr>
    `;
  }).join('');

  const finalStorageFee = totalStorageFee > 0 ? totalStorageFee : rowStorageSum;

  const printWindow = window.open('', '_blank');
  printWindow.document.write(`
    <html>
      <head>
        <title>PHIẾU XUẤT KHO - ${meta?.so_phieu || ''}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 25px; color: #333; font-size: 13px; }
          .header { text-align: center; margin-bottom: 20px; }
          .header h2 { margin: 0 0 5px 0; text-transform: uppercase; }
          .meta { display: flex; justify-content: space-between; margin-bottom: 15px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th, td { border: 1px solid #ccc; padding: 7px 8px; font-size: 12px; }
          th { background-color: #f2f2f2; text-align: center; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>PHIẾU XUẤT KHO</h2>
          <div>Số phiếu: <b>${meta?.so_phieu || ''}</b> | Ngày: <b>${meta?.date || dayjs().format('YYYY-MM-DD')}</b></div>
        </div>
        <div class="meta">
          <div>Người / Đơn vị nhận: <b>${meta?.receiver_name || meta?.customer_name || 'Khách lẻ'}</b></div>
          <div>Biển số xe: <b>${meta?.vehicle || '-'}</b></div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 35px;">STT</th>
              <th>Tên Hàng Hóa / Sản Phẩm</th>
              <th style="width: 60px;">ĐVT</th>
              <th style="width: 80px;">Vị Trí</th>
              <th style="width: 80px;">Số Lượng</th>
              <th style="width: 60px;">Net (kg)</th>
              <th style="width: 85px;">Tổng Net (kg)</th>
              <th style="width: 80px;">Đơn Giá</th>
              <th style="width: 105px;">Thành Tiền</th>
              <th style="width: 75px;">Ngày Lưu</th>
              <th style="width: 90px;">Phí Lưu Kho</th>
              <th>Ghi Chú</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="font-weight: bold; background-color: #fafafa;">
              <td colspan="4" style="text-align: right;">TỔNG CỘNG:</td>
              <td style="text-align: right; color: #096dd9;">${totalQty.toLocaleString()}</td>
              <td></td>
              <td style="text-align: right; color: #13c2c2;">${Math.round(totalNetWeight * 100) / 100} kg</td>
              <td></td>
              <td style="text-align: right; color: #d4380d;">${totalPrice.toLocaleString()} đ</td>
              <td></td>
              <td style="text-align: right; color: #cf1322;">${finalStorageFee.toLocaleString()} đ</td>
              <td></td>
            </tr>
            <tr style="font-weight: bold; background-color: #fff2f0;">
              <td colspan="10" style="text-align: right; color: #cf1322;">
                TỔNG TIỀN LƯU KHO (Free ${freeDays} ngày | Giá ${storageRate.toLocaleString()} đ/kg/ngày):
              </td>
              <td colspan="2" style="text-align: left; color: #cf1322;">${finalStorageFee.toLocaleString()} đ</td>
            </tr>
          </tfoot>
        </table>
        <div style="display: flex; justify-content: space-between; margin-top: 40px; text-align: center;">
          <div style="width: 200px;"><b>Người Nhận Hàng</b><br><br><br><br>...........................</div>
          <div style="width: 200px;"><b>Thủ Kho</b><br><br><br><br>...........................</div>
          <div style="width: 200px;"><b>Kế Toán</b><br><br><br><br>...........................</div>
        </div>
        <script>window.onload = function() { window.print(); };</script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

// =========================================================================
// 6. HÀM XUẤT EXCEL PHIẾU XUẤT KHO
// =========================================================================
export const exportExcelPhieuXuat = (ticketOrPayload, maybeItems) => {
  const { meta, items, totalStorageFee, freeDays, storageRate } = normalizeExportPayload(ticketOrPayload, maybeItems);

  if (!items || items.length === 0) {
    alert('Không có dữ liệu hàng hóa để xuất Excel!');
    return;
  }

  let rowStorageSum = 0;

  let csvContent = '\uFEFF';
  csvContent += `PHIẾU XUẤT KHO: ${meta?.so_phieu || ''}\n`;
  csvContent += `Ngày: ${meta?.date || ''} | Người nhận: ${meta?.receiver_name || meta?.customer_name || ''} | Xe: ${meta?.vehicle || '-'}\n\n`;
  csvContent += 'STT,Tên Sản Phẩm,ĐVT,Vị Trí,Số Lượng,Net (kg),Tổng Net (kg),Đơn Giá,Thành Tiền,Ngày Lưu,Ngày Tính Phí,Phí Lưu Kho,Ghi Chú\n';

  items.forEach((item, index) => {
    const qty = Number(item.so_luong) || 0;
    const net = Number(item.net) || 1;
    const price = Number(item.price) || 0;
    const tongNet = Number(item.tong_net) || (Math.round(qty * net * 100) / 100);
    const totalAmount = qty * net * price;
    const rowFee = Number(item.storageFee || 0);
    rowStorageSum += rowFee;

    const row = [
      index + 1,
      `"${(item.product_name || '').replace(/"/g, '""')}"`,
      `"${item.dvt || 'Thùng'}"`,
      `"${(item.position_name || item.pos || '').replace(/"/g, '""')}"`,
      qty,
      net,
      tongNet,
      price,
      totalAmount,
      typeof item.storageDays === 'number' ? item.storageDays : '',
      typeof item.chargeableDays === 'number' ? item.chargeableDays : '',
      rowFee,
      `"${(item.note || '').replace(/"/g, '""')}"`,
    ];
    csvContent += row.join(',') + '\n';
  });

  const finalStorageFee = totalStorageFee > 0 ? totalStorageFee : rowStorageSum;
  csvContent += `\n"Tổng tiền lưu kho (Free ${freeDays} ngày | Giá ${storageRate.toLocaleString()} đ/kg/ngày)",${finalStorageFee}\n`;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Phieu_Xuat_${meta?.so_phieu || dayjs().format('YYYYMMDD')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// =========================================================================
// ALIAS EXPORTS TƯƠNG THÍCH
// =========================================================================
export const exportPdfPhieuNhap = printPhieuNhap;
export const exportPdfPhieuXuat = printPhieuXuat;