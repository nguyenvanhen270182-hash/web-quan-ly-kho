import React, { useEffect, useState, useMemo } from 'react';
import { 
  Card, Form, Input, InputNumber, DatePicker, Button, 
  Table, Modal, Row, Col, Typography, Flex, Tag, Space, AutoComplete, Alert, message, Grid 
} from 'antd';
import { 
  LeftOutlined, PlusCircleOutlined, DeleteOutlined, 
  SaveOutlined, RedoOutlined, HistoryOutlined, SearchOutlined,
  FilePdfOutlined, FileExcelOutlined, PrinterOutlined 
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { supabase } from '../supabaseClient';
import { exportPdfPhieuXuat, exportExcelPhieuXuat } from '../utils/exportWebUtils';

const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

export default function ExportStock({ selectedUser, onBack }) {
  const screens = useBreakpoint();
  const isMobile = !screens.md;

  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  const [loading, setLoading] = useState(false);
  const [savedData, setSavedData] = useState(null);

  // Cấu hình tiền lưu kho
  const [freeDays, setFreeDays] = useState(15);
  const [storageRate, setStorageRate] = useState(18);

  // Gợi ý AutoComplete & lịch sử đơn giá mặc định
  const [giamSatOptions, setGiamSatOptions] = useState([]);
  const [receiverList, setReceiverList] = useState([]);
  const [vehicleOptions, setVehicleOptions] = useState([]);
  const [priceHistoryRows, setPriceHistoryRows] = useState([]);

  // Modal & Tồn kho
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loadingStock, setLoadingStock] = useState(false);
  const [availableStock, setAvailableStock] = useState([]);
  const [stockSearchText, setStockSearchText] = useState('');
  const [selectedStockRows, setSelectedStockRows] = useState([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);

  const formItems = Form.useWatch('items', form) || [];
  const exportDateWatch = Form.useWatch('date', form);

  // Bóc tách ghi chú
  const parseNoteInfo = (noteStr) => {
    if (!noteStr) return {};
    const addressMatch = noteStr.match(/\|address:\s*([^|]+)/);
    const phoneMatch = noteStr.match(/\|phone:\s*([^|]+)/);
    const xeMatch = noteStr.match(/\|Xe:\s*([^|]+)/);
    const gsMatch = noteStr.match(/\|GS:\s*([^|]+)/);

    const clean = (val) => (val && val !== 'null' && val !== 'nulll' ? val.trim() : '');

    return {
      address: clean(addressMatch ? addressMatch[1] : ''),
      phone: clean(phoneMatch ? phoneMatch[1] : ''),
      xe: clean(xeMatch ? xeMatch[1] : ''),
      gs: clean(gsMatch ? gsMatch[1] : '')
    };
  };

  // Tìm đơn giá mặc định từ lịch sử:
  // 1) Khớp stock_uuid có price > 0
  // 2) Khớp tên sản phẩm + net có price > 0
  // 3) Khớp tên sản phẩm bất kỳ có price > 0
  const findDefaultPrice = (item, rows = priceHistoryRows) => {
    const allValidPriceRows = (rows || []).filter((r) => Number(r.price) > 0);
    if (allValidPriceRows.length === 0) return 0;

    if (item?.stock_uuid) {
      const byUuid = allValidPriceRows.find((r) => r.stock_uuid === item.stock_uuid);
      if (byUuid) return Number(byUuid.price) || 0;
    }

    const prodKey = (item?.product_name || '').trim().toLowerCase();
    const netVal = Number(item?.net || 0);

    if (prodKey) {
      if (netVal > 0) {
        const byProdAndNet = allValidPriceRows.find(
          (r) =>
            (r.product_name || '').trim().toLowerCase() === prodKey &&
            Number(r.net || 0) === netVal
        );
        if (byProdAndNet) return Number(byProdAndNet.price) || 0;
      }

      const byProd = allValidPriceRows.find(
        (r) => (r.product_name || '').trim().toLowerCase() === prodKey
      );
      if (byProd) return Number(byProd.price) || 0;
    }

    return 0;
  };

  // Tính tiền lưu kho cho từng dòng dựa theo số lượng/tổng Net đang xuất
  const calculateRowStorage = (item) => {
    const importDateStr = item?.import_date;
    const tongNetExport = Number(item?.tong_net || 0);
    const free = Number(freeDays) || 0;
    const rate = Number(storageRate) || 0;

    if (!importDateStr || tongNetExport <= 0) {
      return { actualDays: 0, chargeableDays: 0, fee: 0 };
    }

    const baseEndDate = exportDateWatch && dayjs.isDayjs(exportDateWatch)
      ? exportDateWatch.startOf('day')
      : dayjs().startOf('day');

    const start = dayjs(importDateStr).startOf('day');
    const actualDays = Math.max(0, baseEndDate.diff(start, 'day'));
    const chargeableDays = Math.max(0, actualDays - free);
    const fee = Math.round(chargeableDays * tongNetExport * rate);

    return { actualDays, chargeableDays, fee };
  };

  const totalStorageFee = useMemo(() => {
    return formItems.reduce((sum, item) => sum + calculateRowStorage(item).fee, 0);
  }, [formItems, freeDays, storageRate, exportDateWatch]);

  // In phiếu tạm khi đang chọn / chỉnh số lượng trên form
  const handlePrintTemp = () => {
    const values = form.getFieldsValue();
    const items = values.items || [];
    if (items.length === 0) {
      messageApi.warning('Chưa có dòng hàng nào để in phiếu tạm!');
      return;
    }

    const dateFormatted = values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD');
    let tempTotalAmount = 0;

    const enrichedItems = items.map((item) => {
      const st = calculateRowStorage(item);
      const qty = Number(item.so_luong || 0);
      const net = Number(item.net || 0);
      const tongNet = Number(item.tong_net || (Math.round(qty * net * 100) / 100));
      const effectivePrice = Number(item.price || 0) > 0 ? Number(item.price) : findDefaultPrice(item);
      const lineAmount = qty * (net > 0 ? net : 1) * effectivePrice;
      tempTotalAmount += lineAmount;

      return {
        ...item,
        price: effectivePrice,
        tong_net: tongNet,
        amount: lineAmount,
        storageDays: st.actualDays,
        chargeableDays: st.chargeableDays,
        storageFee: st.fee,
        note: item.note || '[PHIẾU TẠM]',
      };
    });

    const tempPayload = {
      soPhieu: `${values.so_phieu || 'PX_TAM'} (TẠM)`,
      giamSat: values.giam_sat || '',
      soXe: values.so_xe || '',
      ngayGiaoDich: dateFormatted,
      nguoiNhan: values.receiver_name || '',
      address: values.address || '',
      phone: values.phone || '',
      note: values.note ? `${values.note} [PHIẾU TẠM]` : 'PHIẾU XUẤT TẠM',
      freeDays: Number(freeDays) || 0,
      storageRate: Number(storageRate) || 0,
      totalStorageFee,
      totalAmount: tempTotalAmount,
      items: enrichedItems,
      isSave: false,
    };

    exportPdfPhieuXuat(tempPayload);
  };

  // 1. TẢI DỮ LIỆU GỢI Ý, ĐƠN GIÁ MẶC ĐỊNH & TÍNH SỐ PHIẾU XUẤT TIẾP THEO
  const initFormData = async () => {
    try {
      const { data, error } = await supabase
        .from('stock_transaction')
        .select('*')
        .eq('user_id', selectedUser)
        .order('id', { ascending: false });

      if (error) throw error;

      if (data && data.length > 0) {
        setPriceHistoryRows(data);

        const outTickets = data
          .filter((t) => t.type === 'OUT' && t.so_phieu && t.so_phieu.toUpperCase().startsWith('PX'))
          .map((t) => {
            const numPart = t.so_phieu.replace(/\D/g, '');
            return numPart ? parseInt(numPart, 10) : 0;
          });

        const maxNum = outTickets.length > 0 ? Math.max(...outTickets) : 0;
        form.setFieldsValue({ so_phieu: `PX${String(maxNum + 1).padStart(3, '0')}` });

        const gsSet = new Set();
        const xeSet = new Set();
        const receiverMap = new Map();

        data.forEach((row) => {
          const parsed = parseNoteInfo(row.note);
          if (parsed.gs) gsSet.add(parsed.gs);
          if (parsed.xe) xeSet.add(parsed.xe);

          if (row.receiver_name && !receiverMap.has(row.receiver_name.trim().toLowerCase())) {
            receiverMap.set(row.receiver_name.trim().toLowerCase(), {
              value: row.receiver_name,
              label: row.receiver_name,
              address: parsed.address,
              phone: parsed.phone,
              receiver_code: row.receiver_code || 'R2'
            });
          }
        });

        setGiamSatOptions(Array.from(gsSet).map((gs) => ({ value: gs })));
        setVehicleOptions(Array.from(xeSet).map((xe) => ({ value: xe })));
        setReceiverList(Array.from(receiverMap.values()));
      } else {
        setPriceHistoryRows([]);
        form.setFieldsValue({ so_phieu: 'PX001' });
      }
    } catch (err) {
      form.setFieldsValue({ so_phieu: 'PX001' });
    }
  };

  const handleSelectReceiver = (val) => {
    const found = receiverList.find((r) => r.value.toLowerCase() === val.toLowerCase());
    if (found) {
      form.setFieldsValue({
        address: found.address || '',
        phone: found.phone || '',
        receiver_code: found.receiver_code || 'R2'
      });
    }
  };

  // 3. TÍNH TOÁN TỒN KHO & LẤY ĐƠN GIÁ TỪ CHÍNH LÔ NHẬP
  const fetchAvailableStock = async () => {
    setLoadingStock(true);
    try {
      const { data, error } = await supabase
        .from('stock_transaction')
        .select('*')
        .eq('user_id', selectedUser)
        .order('id', { ascending: true });

      if (error) throw error;

      const latestFirstRows = [...(data || [])].reverse();
      setPriceHistoryRows(latestFirstRows);

      const stockMap = new Map();

      (data || []).forEach((row) => {
        const lotKey = row.type === 'IN' ? (row.ref_uuid || row.stock_uuid || row.uuid) : row.stock_uuid;
        if (!lotKey) return;

        if (!stockMap.has(lotKey)) {
          stockMap.set(lotKey, {
            stock_uuid: lotKey,
            product_name: row.product_name || '',
            product_code: row.product_code || 'PRO0',
            customer_name: row.customer_name || '',
            customer_code: row.customer_code || 'CUS0',
            position_name: row.position_name || '',
            position_code: row.position_code || 'POS0',
            lot_no: row.lot_no || '',
            dvt: row.dvt || 'Thùng',
            net: Number(row.net || 0),
            price: Number(row.price || 0),
            default_price: Number(row.price || 0),
            import_date: row.type === 'IN' ? row.date : '',
            in_qty: 0,
            out_qty: 0,
            mfg: row.mfg || '',
            exp: row.exp || ''
          });
        }

        const item = stockMap.get(lotKey);
        const rowPrice = Number(row.price || 0);
        if (row.type === 'IN' && rowPrice > 0) {
          item.price = rowPrice;
          item.default_price = rowPrice;
        } else if (rowPrice > 0 && !(Number(item.default_price) > 0)) {
          item.price = rowPrice;
          item.default_price = rowPrice;
        }

        if (row.type === 'IN') {
          item.in_qty += Number(row.so_luong || 0);
          if (row.date) item.import_date = row.date;
          if (row.product_name) item.product_name = row.product_name;
          if (row.customer_name) item.customer_name = row.customer_name;
          if (row.position_name) item.position_name = row.position_name;
          if (row.net) item.net = Number(row.net);
          if (row.dvt) item.dvt = row.dvt;
        } else if (row.type === 'OUT') {
          item.out_qty += Number(row.so_luong || 0);
        }
      });

      const stockAvailableList = [];
      stockMap.forEach((val) => {
        const ton = val.in_qty - val.out_qty;
        if (ton > 0) {
          const resolvedPrice =
            Number(val.default_price || 0) > 0
              ? Number(val.default_price)
              : findDefaultPrice(val, latestFirstRows);

          stockAvailableList.push({
            ...val,
            key: val.stock_uuid,
            price: resolvedPrice,
            default_price: resolvedPrice,
            ton_sl: ton,
            ton_net: Math.round(ton * val.net * 100) / 100
          });
        }
      });

      setAvailableStock(stockAvailableList);
    } catch (err) {
      messageApi.error('Lỗi tính tồn: ' + err.message);
    }
    setLoadingStock(false);
  };

  useEffect(() => {
    initFormData();
  }, [selectedUser]);

  const handleOpenStockModal = () => {
    setIsModalOpen(true);
    setSelectedStockRows([]);
    setSelectedRowKeys([]);
    fetchAvailableStock();
  };

 const handleAddSelectedStockToForm = () => {
    if (selectedStockRows.length === 0) {
      messageApi.warning('Vui lòng chọn ít nhất 1 mặt hàng tồn!');
      return;
    }

    const currentItems = form.getFieldValue('items') || [];
    const validPriceHistory = (priceHistoryRows || []).filter((r) => Number(r.price) > 0);

    const newItems = selectedStockRows.map((stock) => {
      const prodKey = (stock.product_name || '').trim().toLowerCase();
      const netVal = Number(stock.net || 0);

      // Ưu tiên 1: cùng tên SP + cùng Net trong lịch sử có giá > 0
      const matchExact = validPriceHistory.find(
        (r) =>
          (r.product_name || '').trim().toLowerCase() === prodKey &&
          Number(r.net || 0) === netVal
      );

      // Ưu tiên 2: cùng tên SP trong lịch sử có giá > 0
      const matchProd = validPriceHistory.find(
        (r) => (r.product_name || '').trim().toLowerCase() === prodKey
      );

      const resolvedPrice =
        Number(stock.default_price || 0) > 0
          ? Number(stock.default_price)
          : matchExact
          ? Number(matchExact.price)
          : matchProd
          ? Number(matchProd.price)
          : 0;

      return {
        stock_uuid: stock.stock_uuid,
        product_name: stock.product_name,
        product_code: stock.product_code,
        customer_name: stock.customer_name,
        customer_code: stock.customer_code,
        position_name: stock.position_name,
        position_code: stock.position_code,
        lot_no: stock.lot_no,
        dvt: stock.dvt,
        net: stock.net,
        import_date: stock.import_date || stock.date || '',
        origin_ton: Number(stock.ton_sl),
        so_luong: Number(stock.ton_sl),
        tong_net: Math.round(stock.ton_sl * stock.net * 100) / 100,
        price: resolvedPrice,
        mfg: stock.mfg ? dayjs(stock.mfg) : null,
        exp: stock.exp ? dayjs(stock.exp) : null,
      };
    });

    form.setFieldsValue({ items: [...currentItems, ...newItems] });
    setIsModalOpen(false);
  };

  const handleQuantityChange = (val, fieldIndex) => {
    const items = form.getFieldValue('items') || [];
    const item = items[fieldIndex];
    if (!item) return;

    const net = Number(item.net || 0);
    const originTon = Number(item.origin_ton || 0);
    let sl = Number(val || 0);

    if (originTon > 0 && sl > originTon) {
      messageApi.open({
        type: 'warning',
        content: `⚠️ Đã nhập quá tồn kho! Mặt hàng "${item.product_name || 'này'}" chỉ còn tồn tối đa ${originTon} ${item.dvt || 'Thùng'}.`,
        duration: 3,
      });
      sl = originTon;
    }

    const tongNet = Math.round(net * sl * 100) / 100;
    items[fieldIndex] = {
      ...item,
      so_luong: sl,
      tong_net: tongNet
    };
    form.setFieldsValue({ items: [...items] });
  };

  // 4. LƯU BẢN GHI, GẮN TIỀN LƯU KHO VÀO SAVEDDATA & LÀM SẠCH FORM
  const handleSave = async (values) => {
    if (!values.items || values.items.length === 0) {
      messageApi.warning('Vui lòng chọn ít nhất 1 mặt hàng để xuất!');
      return;
    }

    for (let i = 0; i < values.items.length; i++) {
      const it = values.items[i];
      const origin = Number(it.origin_ton || 0);
      const qty = Number(it.so_luong || 0);

      if (qty <= 0) {
        messageApi.error(`Dòng #${i + 1} (${it.product_name}): Số lượng xuất phải lớn hơn 0!`);
        return;
      }

      if (origin > 0 && qty > origin) {
        messageApi.error(`Dòng #${i + 1} (${it.product_name}): Xuất ${qty} vượt tồn khả dụng (${origin})!`);
        return;
      }
    }

    setLoading(true);
    const dateFormatted = values.date ? values.date.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD');
    const exportBatchUuid = `PX_${crypto.randomUUID()}`;

    const soPhieu = values.so_phieu || '';
    const address = values.address || 'null';
    const sdt = values.phone || 'null';
    const soXe = values.so_xe || 'null';
    const nguoiGiamSat = values.giam_sat || 'null';
    const userNote = values.note || 'null';

    const fullExportNote = `PX: ${soPhieu} |address: ${address} |phone: ${sdt} |Xe: ${soXe} |GS: ${nguoiGiamSat} |Note: ${userNote}`;

    const enrichedItems = values.items.map((item) => {
      const tongNetExport = Number(item.tong_net || Math.round((Number(item.so_luong || 0) * Number(item.net || 0)) * 100) / 100);
      const resolvedPrice = Number(item.price || 0) > 0 ? Number(item.price) : findDefaultPrice(item);
      const start = item.import_date ? dayjs(item.import_date).startOf('day') : dayjs(dateFormatted).startOf('day');
      const end = dayjs(dateFormatted).startOf('day');
      const actualDays = item.import_date ? Math.max(0, end.diff(start, 'day')) : 0;
      const chargeableDays = Math.max(0, actualDays - (Number(freeDays) || 0));
      const storageFee = Math.round(chargeableDays * tongNetExport * (Number(storageRate) || 0));

      return {
        ...item,
        price: resolvedPrice,
        tong_net: tongNetExport,
        storageDays: actualDays,
        chargeableDays,
        storageFee
      };
    });

    const computedTotalStorageFee = enrichedItems.reduce((sum, it) => sum + (it.storageFee || 0), 0);

    const insertPayload = enrichedItems.map((item) => {
      const lineUuid = `TX_${crypto.randomUUID()}`;

      return {
        user_id: selectedUser,
        type: 'OUT',
        date: dateFormatted,
        so_phieu: values.so_phieu,
        ref_so_phieu: values.so_phieu,
        receiver_name: values.receiver_name || '',
        receiver_code: values.receiver_code || 'R2',
        customer_name: item.customer_name || '',
        customer_code: item.customer_code || 'CUS0',
        position_name: item.position_name || '',
        position_code: item.position_code || 'POS0',
        lot_no: item.lot_no || '',
        product_name: item.product_name,
        product_code: item.product_code || 'PRO0',
        dvt: item.dvt || 'Thùng',
        so_luong: Number(item.so_luong || 0),
        net: Number(item.net || 0),
        tong_net: Number(item.tong_net || 0),
        price: Number(item.price || 0),
        mfg: item.mfg ? (dayjs.isDayjs(item.mfg) ? item.mfg.format('YYYY-MM-DD') : item.mfg) : '',
        exp: item.exp ? (dayjs.isDayjs(item.exp) ? item.exp.format('YYYY-MM-DD') : item.exp) : '',
        note: fullExportNote,
        uuid: lineUuid,
        ref_uuid: exportBatchUuid,
        stock_uuid: item.stock_uuid,
        created_at: new Date().toISOString()
      };
    });

    const { error } = await supabase.from('stock_transaction').insert(insertPayload);

    if (error) {
      messageApi.error('Lỗi xuất kho: ' + error.message);
    } else {
      messageApi.success(`Đã xuất thành công ${insertPayload.length} dòng hàng!`);
      
      const currentSavedData = {
        soPhieu: values.so_phieu,
        giamSat: values.giam_sat || '',
        soXe: values.so_xe || '',
        ngayGiaoDich: dateFormatted,
        nguoiNhan: values.receiver_name || '',
        address: values.address || '',
        phone: values.phone || '',
        note: values.note || '',
        freeDays: Number(freeDays) || 0,
        storageRate: Number(storageRate) || 0,
        totalStorageFee: computedTotalStorageFee,
        items: enrichedItems
      };

      setSavedData(currentSavedData);

      form.resetFields();
      form.setFieldsValue({ date: dayjs(), items: [] });
      initFormData();
    }
    setLoading(false);
  };

  const handleClearForm = () => {
    form.resetFields();
    form.setFieldsValue({ date: dayjs(), items: [] });
    setSavedData(null);
    initFormData();
  };

  const existingStockUuids = formItems.map((it) => it?.stock_uuid).filter(Boolean);
  const totalQty = formItems.reduce((sum, item) => sum + Number(item?.so_luong || 0), 0);
  const totalNet = formItems.reduce((sum, item) => sum + Number(item?.tong_net || 0), 0);

  // 1. Tính tổng từ TẤT CẢ các key đã chọn (bất kể đang đứng ở trang 1, 2 hay 3)
const selectedStockSummary = useMemo(() => {
  const keySet = new Set(selectedRowKeys);
  let totalQty = 0;
  let totalNet = 0;
  let count = 0;

  for (const row of availableStock) {
    if (!keySet.has(row.stock_uuid)) continue;
    count += 1;

    const qty = Number(row.ton_sl ?? row.so_luong ?? 0) || 0;
    const net = Number(row.net ?? 0) || 0;
    const rowNet =
      row.ton_net != null && row.ton_net !== ''
        ? Number(row.ton_net) || 0
        : Math.round(qty * net * 100) / 100;

    totalQty += qty;
    totalNet += rowNet;
  }

  return {
    count,
    totalQty,
    totalNet: Math.round(totalNet * 100) / 100,
  };
}, [availableStock, selectedRowKeys]);

  const stockColumns = [
    { title: 'Tên Sản Phẩm', dataIndex: 'product_name', key: 'product_name', width: 140, render: (t) => <b>{t}</b> },
    { title: 'Chủ Hàng', dataIndex: 'customer_name', key: 'customer_name', width: 120 },
    { title: 'Vị Trí', dataIndex: 'position_name', key: 'position_name', width: 110 },
    { title: 'ĐVT', dataIndex: 'dvt', key: 'dvt', width: 75, align: 'center' },
    { title: 'Net', dataIndex: 'net', key: 'net', width: 75, align: 'right' },
    { title: 'Giá Gợi Ý', dataIndex: 'default_price', key: 'default_price', width: 95, align: 'right', render: (p) => (p > 0 ? `${Number(p).toLocaleString()} đ` : '-') },
    { 
      title: 'Tồn Khả Dụng', 
      dataIndex: 'ton_sl', 
      key: 'ton_sl', 
      align: 'right', 
      width: 130,
      render: (sl, r) => (
        <Tag color={existingStockUuids.includes(r.stock_uuid) ? 'default' : 'green'} style={{ fontWeight: 'bold' }}>
          {sl} {r.dvt} ({r.ton_net} kg)
        </Tag>
      )
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 95,
      align: 'center',
      render: (_, r) => existingStockUuids.includes(r.stock_uuid) ? <Tag color="orange">Đã chọn</Tag> : <Tag color="blue">Sẵn sàng</Tag>
    }
  ];

  const filteredAvailableStock = availableStock.filter((s) => {
    const term = stockSearchText.toLowerCase().trim();
    return !term || 
      s.product_name?.toLowerCase().includes(term) || 
      s.customer_name?.toLowerCase().includes(term) || 
      s.position_name?.toLowerCase().includes(term);
  });

  const groupedSummary = useMemo(() => {
    const map = new Map();

    formItems.forEach((item) => {
      if (!item?.product_name) return;
      const name = item.product_name.trim();
      const net = Number(item.net || 0);
      const key = `${name}___${net}`;
      const sl = Number(item.so_luong || 0);
      const kgs = Number(item.tong_net || Math.round(sl * net * 100) / 100);

      if (!map.has(key)) {
        map.set(key, {
          product_name: name,
          dvt: item.dvt || 'Thùng',
          net: net,
          total_sl: 0,
          total_kgs: 0,
        });
      }

      const current = map.get(key);
      current.total_sl += sl;
      current.total_kgs += kgs;
    });

    return Array.from(map.values());
  }, [formItems]);

  return (
    <Card 
      title={<span style={{ fontWeight: 'bold', fontSize: isMobile ? 16 : 18 }}>PHIẾU XUẤT KHO</span>} 
      extra={<Button icon={<LeftOutlined />} onClick={onBack} size={isMobile ? 'small' : 'middle'} style={{ fontWeight: 'bold' }}>Quay lại</Button>}
      bodyStyle={{ padding: isMobile ? '8px' : '16px' }}
      style={{ maxWidth: 1150, width: '100%', margin: '0 auto', background: '#ffffff', borderRadius: '8px' }}
    >
      {contextHolder}

      <Form 
        form={form} 
        layout="vertical" 
        onFinish={handleSave}
        initialValues={{
          date: dayjs(),
          items: []
        }}
      >
        <Form.Item name="receiver_code" hidden><Input /></Form.Item>

        {/* HEADER PHIẾU XUẤT */}
        <Card size="small" title="Thông tin phiếu xuất & Người nhận" bodyStyle={{ padding: isMobile ? '8px' : '12px' }} style={{ background: '#f5faff', borderColor: '#91caff', marginBottom: 12 }}>
          <Row gutter={[8, 4]}>
            <Col xs={12} sm={12} md={8}>
              <Form.Item name="date" label="Ngày xuất" rules={[{ required: true, message: 'Chọn ngày' }]}>
                <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
              </Form.Item>
            </Col>
            <Col xs={12} sm={12} md={8}>
              <Form.Item name="so_phieu" label="Số Phiếu Xuất" rules={[{ required: true, message: 'Nhập số phiếu' }]}>
                <Input placeholder="VD: PX001" style={{ fontWeight: 'bold' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Form.Item name="giam_sat" label="Giám sát / Thủ kho">
                <AutoComplete
                  options={giamSatOptions}
                  placeholder="Chọn / Gõ tên GS"
                  filterOption={(input, option) => option.value.toUpperCase().includes(input.toUpperCase())}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={[8, 4]}>
            <Col xs={24} sm={12} md={8}>
              <Form.Item name="receiver_name" label="Khách hàng / Người nhận" rules={[{ required: true, message: 'Nhập người nhận' }]}>
                <AutoComplete
                  options={receiverList}
                  onSelect={handleSelectReceiver}
                  placeholder="Chọn để tự điền thông tin"
                  filterOption={(input, option) => option.value.toUpperCase().includes(input.toUpperCase())}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Form.Item name="address" label="Địa chỉ giao hàng">
                <Input placeholder="Quảng Ngãi, TP.HCM..." />
              </Form.Item>
            </Col>
            <Col xs={12} sm={6} md={4}>
              <Form.Item name="phone" label="Số điện thoại">
                <Input placeholder="0909..." />
              </Form.Item>
            </Col>
            <Col xs={12} sm={6} md={4}>
              <Form.Item name="so_xe" label="Số xe tải">
                <AutoComplete
                  options={vehicleOptions}
                  placeholder="51C-79632"
                  filterOption={(input, option) => option.value.toUpperCase().includes(input.toUpperCase())}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={[8, 4]}>
            <Col span={24}>
              <Form.Item name="note" label="Ghi chú phiếu xuất" style={{ marginBottom: 0 }}>
                <Input placeholder="VD: xuất chiều, kiểm đếm kỹ..." />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        {/* THANH CÔNG CỤ DÒNG HÀNG XUẤT */}
        <Flex justify="space-between" align="center" wrap="wrap" gap={8} style={{ marginBottom: 10 }}>
          <Title level={5} style={{ margin: 0, fontSize: isMobile ? 14 : 16 }}>Danh Sách Hàng Xuất</Title>
          <Space wrap size={[6, 6]}>
            <Button
              size={isMobile ? 'small' : 'middle'}
              icon={<PrinterOutlined />}
              onClick={handlePrintTemp}
              style={{ background: '#faad14', borderColor: '#faad14', color: '#fff', fontWeight: 'bold' }}
            >
              In Tạm
            </Button>
            <Button 
              type="primary" 
              size={isMobile ? 'small' : 'middle'}
              icon={<PlusCircleOutlined />} 
              onClick={handleOpenStockModal}
              style={{ background: '#1890ff', fontWeight: 'bold' }}
            >
              + Chọn Từ Tồn Kho
            </Button>
          </Space>
        </Flex>

        {/* DANH SÁCH CÁC DÒNG HÀNG XUẤT */}
        <Form.List name="items">
          {(fields, { remove }) => (
            <Flex vertical gap="small" style={{ width: '100%' }}>
              {fields.length === 0 && (
                <Card style={{ textAlign: 'center', background: '#fafafa', borderStyle: 'dashed' }}>
                  <Text type="secondary">Chưa có dòng hàng nào. Bấm nút <b>"+ Chọn Từ Tồn Kho"</b> ở trên để chọn hàng.</Text>
                </Card>
              )}

              {fields.map(({ key, name, ...restField }, index) => {
                const itemData = formItems[name] || {};
                const originTon = Number(itemData.origin_ton || 0);
                const currentSl = Number(itemData.so_luong || 0);
                const remainingTon = originTon - currentSl;
                const rowStorage = calculateRowStorage(itemData);

                return (
                  <Card 
                    key={key} 
                    size="small" 
                    bodyStyle={{ padding: isMobile ? '8px' : '12px', backgroundColor: '#f8e9d2' }}
                    title={
                      <Space wrap size={[4, 4]}>
                        <Text strong style={{ fontSize: isMobile ? 15 : 17, color: '#0958d9', backgroundColor: '#e6f7ff', padding: '3px 10px', borderRadius: '4px', border: '1px solid #91caff' }}>
                          📦 Dòng #{index + 1}: {itemData.product_name || 'Chưa có tên SP'}
                        </Text>
                        <Tag color="blue" style={{ fontSize: 11 }}>Chủ: {itemData.customer_name || 'N/A'}</Tag>
                        <Tag color="cyan" style={{ fontSize: 11 }}>Vị trí: {itemData.position_name || 'N/A'}</Tag>
                        <Tag color={remainingTon < 0 ? 'red' : 'orange'} style={{ fontWeight: 'bold', fontSize: 11 }}>
                          Còn: {remainingTon} / {originTon} {itemData.dvt}
                        </Tag>
                        <Tag color={rowStorage.fee > 0 ? 'volcano' : 'green'} style={{ fontWeight: 'bold', fontSize: 11 }}>
                          🧊 Lưu {rowStorage.actualDays}d (Tính {rowStorage.chargeableDays}d): {rowStorage.fee.toLocaleString()} đ
                        </Tag>
                      </Space>
                    }
                    extra={
                      <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => remove(name)}>
                        Xóa
                      </Button>
                    }
                    style={{ background: '#fcfcfc', border: '1px solid #d9d9d9', borderRadius: 6 }}
                  >
                    <Form.Item {...restField} name={[name, 'product_name']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'product_code']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'customer_name']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'customer_code']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'position_name']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'position_code']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'lot_no']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'origin_ton']} hidden><InputNumber /></Form.Item>
                    <Form.Item {...restField} name={[name, 'stock_uuid']} hidden><Input /></Form.Item>
                    <Form.Item {...restField} name={[name, 'import_date']} hidden><Input /></Form.Item>

                    <Row gutter={[6, 6]}>
                      <Col xs={8} sm={8} md={4}>
                        <Form.Item {...restField} name={[name, 'dvt']} label="ĐVT" style={{ marginBottom: 0 }}>
                          <Input disabled size="small" style={{ textAlign: 'center' }} />
                        </Form.Item>
                      </Col>
                      <Col xs={8} sm={8} md={4}>
                        <Form.Item {...restField} name={[name, 'net']} label="Net" style={{ marginBottom: 0 }}>
                          <InputNumber disabled size="small" style={{ width: '100%' }} />
                        </Form.Item>
                      </Col>
                      <Col xs={8} sm={8} md={5}>
                        <Form.Item
                          {...restField}
                          name={[name, 'so_luong']}
                          label={`SL (Tồn: ${originTon})`}
                          rules={[{ required: true, message: 'Nhập SL' }]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber 
                            size="small"
                            min={1} 
                            style={{ width: '100%', fontWeight: 'bold' }} 
                            onChange={(val) => handleQuantityChange(val, name)} 
                            onBlur={(e) => handleQuantityChange(e.target.value, name)}
                          />
                        </Form.Item>
                      </Col>
                      <Col xs={12} sm={12} md={5}>
                        <Form.Item {...restField} name={[name, 'tong_net']} label="Tổng Net (Kg)" style={{ marginBottom: 0 }}>
                          <InputNumber disabled size="small" style={{ width: '100%', fontWeight: 'bold', color: '#cf1322' }} />
                        </Form.Item>
                      </Col>
                      <Col xs={12} sm={12} md={6}>
                        <Form.Item {...restField} name={[name, 'price']} label="Đơn giá" style={{ marginBottom: 0 }}>
                          <InputNumber size="small" min={0} style={{ width: '100%' }} />
                        </Form.Item>
                      </Col>
                    </Row>
                  </Card>
                );
              })}
            </Flex>
          )}
        </Form.List>

        {/* TỔNG KẾT VÀ NÚT LƯU */}
        <Card 
          bodyStyle={{ padding: isMobile ? '10px' : '16px' }}
          style={{ 
            marginTop: 14, 
            background: '#c9e8ae', 
            borderColor: '#91caff', 
            borderRadius: 8 
          }}
        >
          <Flex vertical gap="small">
            {groupedSummary.length > 0 && (
              <Flex vertical gap="small" style={{ width: '100%' }}>
                <Text strong style={{ color: '#0958d9', fontSize: isMobile ? 14 : 15 }}>
                  📋 Chi tiết xuất theo phân loại:
                </Text>
                <Flex wrap="wrap" gap={4}>
                  {groupedSummary.map((g, idx) => (
                    <Tag 
                      key={idx} 
                      color="blue" 
                      style={{ 
                        fontSize: isMobile ? 12 : 14, 
                        padding: '3px 8px', 
                        borderRadius: 4,
                        margin: 0
                      }}
                    >
                      <b>{g.product_name}</b> {g.net > 0 ? `(${g.net}kg)` : ''}:{' '}
                      <span style={{ color: '#cf1322', fontWeight: 'bold' }}>
                        {g.total_sl.toLocaleString()} {g.dvt}
                      </span>{' '}
                      ({Math.round(g.total_kgs * 100) / 100} kg)
                    </Tag>
                  ))}
                </Flex>
              </Flex>
            )}

            <Flex 
              justify="center" 
              align="center" 
              wrap="wrap" 
              gap={8} 
              style={{ borderTop: '1px dashed #adc6ff', paddingTop: 8 }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>🎁 Free:</span>
              <InputNumber
                size="small"
                min={0}
                max={365}
                value={freeDays}
                onChange={(val) => setFreeDays(val ?? 0)}
                style={{ width: 58, fontWeight: 'bold' }}
              />
              <span style={{ fontSize: 13, fontWeight: 600 }}>ngày | Giá:</span>
              <InputNumber
                size="small"
                min={0}
                value={storageRate}
                onChange={(val) => setStorageRate(val ?? 0)}
                style={{ width: 65, fontWeight: 'bold' }}
              />
              <span style={{ fontSize: 13, fontWeight: 600 }}>đ/kg/ngày ➔</span>
              <span style={{ fontSize: isMobile ? 14 : 16, fontWeight: 'bold', color: '#cf1322' }}>
                🧊 Tổng phí lưu kho: {totalStorageFee.toLocaleString()} đ
              </span>
            </Flex>

            <div style={{ textAlign: 'center', borderTop: '1px dashed #adc6ff', paddingTop: 8 }}>
              <Title level={5} style={{ margin: 0, color: '#096dd9', fontSize: isMobile ? 14 : 16 }}>
                Tổng xuất: {totalQty.toLocaleString()} Thùng | {Math.round(totalNet * 100) / 100} Kgs
              </Title>
            </div>

            <Button 
              type="primary" 
              htmlType="submit" 
              icon={<SaveOutlined />} 
              loading={loading} 
              block 
              style={{ 
                height: 42, 
                fontSize: 15, 
                fontWeight: 'bold', 
                background: '#388E3C' 
              }}
            >
              LƯU PHIẾU XUẤT KHO
            </Button>
          </Flex>
        </Card>
      </Form>

      {/* MODAL CHỌN TỒN KHO */}
       <Modal
  title="CHỌN HÀNG TỪ TỒN KHO"
  open={isModalOpen}
  onCancel={() => setIsModalOpen(false)}
  width={isMobile ? '96%' : 980}
  style={{ top: 16 }}
  footer={
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
      }}
    >
      <div
        style={{
          padding: '6px 12px',
          background: '#f0f7ff',
          border: '1px solid #91caff',
          borderRadius: 6,
          fontSize: 13,
          fontWeight: 500,
        }}
      >
        Đã chọn: <b>{selectedStockSummary.count}</b> lô &nbsp;|&nbsp;
        Tổng SL: <b style={{ color: '#096dd9' }}>{selectedStockSummary.totalQty.toLocaleString()}</b> &nbsp;|&nbsp;
        Tổng Net: <b style={{ color: '#00897b' }}>{selectedStockSummary.totalNet.toLocaleString()} kg</b>
      </div>

      <Space>
        <Button onClick={() => setIsModalOpen(false)}>Đóng</Button>
        <Button
          type="primary"
          disabled={selectedStockSummary.count === 0}
          onClick={handleAddSelectedStockToForm}
        >
          Thêm ({selectedStockSummary.count}) dòng
        </Button>
      </Space>
    </div>
  }
>
  {/* 1. Ô tìm kiếm */}
  <Input
    allowClear
    prefix={<SearchOutlined />}
    placeholder="Tìm theo tên sản phẩm, chủ hàng, vị trí..."
    value={stockSearchText}
    onChange={(e) => setStockSearchText(e.target.value)}
    style={{ marginBottom: 10 }}
  />

  {/* 2. Bảng tồn kho */}
  <Table
    rowKey="stock_uuid"
    size="small"
    loading={loadingStock}
    columns={stockColumns}
    dataSource={filteredAvailableStock}
    scroll={{ x: 760, y: 300 }}
    pagination={{ pageSize: 10 }}
    rowSelection={{
      preserveSelectedRowKeys: true,
      selectedRowKeys,
      onChange: (keys) => {
        setSelectedRowKeys(keys);
        const keySet = new Set(keys);
        setSelectedStockRows(availableStock.filter((r) => keySet.has(r.stock_uuid)));
      },
    }}
  />
</Modal>
       
      {/* KẾT QUẢ VỪA XUẤT */}
      {savedData && (
        <Card style={{ marginTop: 16, background: '#f6ffed', borderColor: '#b7eb8f', borderRadius: 8 }}>
          <Flex vertical gap="small">
            <Alert
              message={`✅ Đã xuất kho thành công phiếu #${savedData.soPhieu} (${savedData.items.length} dòng hàng) — Phí lưu kho: ${(savedData.totalStorageFee || 0).toLocaleString()} đ`}
              type="success"
              showIcon
            />
            
            <Card size="small" title="Tùy chọn in & Xuất file" style={{ background: '#fff' }}>
              <Row gutter={[8, 8]}>
                <Col xs={24} sm={8}>
                  <Button 
                    type="primary" 
                    danger 
                    icon={<FilePdfOutlined />} 
                    block 
                    onClick={() => exportPdfPhieuXuat({ ...savedData, isSave: true })}
                  >
                    Xuất PDF
                  </Button>
                </Col>
                <Col xs={12} sm={8}>
                  <Button 
                    style={{ background: '#388E3C', color: '#fff' }} 
                    icon={<FileExcelOutlined />} 
                    block 
                    onClick={() => exportExcelPhieuXuat(savedData)}
                  >
                    Xuất Excel
                  </Button>
                </Col>
                <Col xs={12} sm={8}>
                  <Button 
                    icon={<PrinterOutlined />} 
                    block 
                    onClick={() => exportPdfPhieuXuat({ ...savedData, isSave: false })}
                  >
                    In Phiếu
                  </Button>
                </Col>
              </Row>
            </Card>

            <Row gutter={[8, 8]}>
              <Col span={12}>
                <Button icon={<RedoOutlined />} onClick={handleClearForm} block>
                  Tạo Phiếu Mới
                </Button>
              </Col>
              <Col span={12}>
                <Button type="primary" icon={<HistoryOutlined />} onClick={onBack} block style={{ background: '#1890ff' }}>
                  Xem Lịch Sử
                </Button>
              </Col>
            </Row>
          </Flex>
        </Card>
      )}
    </Card>
  );
}