import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import QRCode from 'qrcode';
import { formatDateTimeGmt7 } from './timezone';

export interface TempDocxExportItem {
  username: string;
  displayName: string;
  password?: string;
  role: 'normal' | 'admin';
  groupName?: string;
  status?: 'pending_activation' | 'ready' | 'active' | 'expired' | 'revoked';
  activationAt: string | null;
  expiresAt: string;
  advancedSecurity: boolean;
  maxSessions: number;
  sessionTtlMinutes: number;
  note?: string;
  accessTokenLinkPath?: string;
}

const STATUS_TEXT: Record<string, string> = {
  pending_activation: 'Chờ kích hoạt',
  ready: 'Sẵn sàng kích hoạt',
  active: 'Đang hoạt động',
  expired: 'Đã hết hạn',
  revoked: 'Đã thu hồi',
};

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildLabeledLine(label: string, value: string, boldValue = false): Paragraph {
  return new Paragraph({
    spacing: { after: 60 },
    children: [
      new TextRun({ text: `${label}: `, bold: true, size: 20, font: 'Calibri' }),
      new TextRun({ text: value, bold: boldValue, size: 20, font: 'Calibri' }),
    ],
  });
}

export async function exportTempAccountsToDocx(
  items: TempDocxExportItem[],
  options: { origin: string; exportedAtText: string; filename: string }
): Promise<void> {
  if (items.length === 0) return;

  const qrImages = await Promise.all(
    items.map(async (item) => {
      if (!item.accessTokenLinkPath) return null;
      const fullUrl = `${options.origin}${item.accessTokenLinkPath}`;
      const dataUrl = await QRCode.toDataURL(fullUrl, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      return { fullUrl, bytes: dataUrlToUint8Array(dataUrl) };
    })
  );

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'DANH SÁCH TÀI KHOẢN TẠM THỜI',
          bold: true,
          size: 32,
          color: '1D39C4',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: 'Hệ thống Mô phỏng Cảnh báo An toàn Đường sắt Tốc độ cao — UTT HSR',
          size: 22,
          color: '434343',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: `Thời gian xuất: ${options.exportedAtText} (GMT+7) - Tổng cộng: ${items.length} tài khoản`,
          italics: true,
          size: 19,
          color: '595959',
          font: 'Calibri',
        }),
      ],
    }),
  ];

  items.forEach((item, idx) => {
    const qrInfo = qrImages[idx];
    const activationLabel = item.activationAt
      ? formatDateTimeGmt7(item.activationAt)
      : 'Bất kỳ lúc nào trước hạn';
    const expiresLabel = formatDateTimeGmt7(item.expiresAt);
    const statusLabel = (item.status && STATUS_TEXT[item.status]) || 'Đang hiệu lực';
    const sessionLabel = item.advancedSecurity
      ? `Bảo mật nâng cao (${item.maxSessions} phiên - ${item.sessionTtlMinutes} phút/phiên)`
      : 'Tự do đến lúc hết hạn';

    const leftLines: Paragraph[] = [
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: `${idx + 1}. ${item.displayName || item.username}`,
            bold: true,
            size: 24,
            color: '141414',
            font: 'Calibri',
          }),
        ],
      }),
      buildLabeledLine('Tên đăng nhập', item.username, true),
      ...(item.password ? [buildLabeledLine('Mật khẩu', item.password, true)] : []),
      buildLabeledLine('Vai trò', item.role === 'admin' ? 'Quản trị viên (Admin)' : 'Người dùng'),
      ...(item.groupName ? [buildLabeledLine('Nhóm', item.groupName)] : []),
      buildLabeledLine('Trạng thái', statusLabel),
      buildLabeledLine('Kích hoạt (GMT+7)', activationLabel),
      buildLabeledLine('Hết hạn (GMT+7)', expiresLabel),
      buildLabeledLine('Phiên truy cập', sessionLabel),
      ...(item.note ? [buildLabeledLine('Ghi chú', item.note)] : []),
      ...(qrInfo
        ? [
            new Paragraph({
              spacing: { before: 40, after: 40 },
              children: [
                new TextRun({
                  text: 'Liên kết truy cập nhanh: ',
                  bold: true,
                  size: 19,
                  font: 'Calibri',
                }),
                new TextRun({
                  text: qrInfo.fullUrl,
                  size: 18,
                  color: '0958D9',
                  font: 'Calibri',
                }),
              ],
            }),
          ]
        : []),
    ];

    const rightCellChildren: Paragraph[] = qrInfo
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [
              new ImageRun({
                type: 'png',
                data: qrInfo.bytes,
                transformation: { width: 112, height: 112 },
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: 'Quét mã QR để đăng nhập nhanh',
                size: 17,
                color: '595959',
                font: 'Calibri',
              }),
            ],
          }),
        ]
      : [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: 'Không có liên kết QR',
                size: 18,
                color: '8C8C8C',
                font: 'Calibri',
              }),
            ],
          }),
        ];

    const cardTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 6, color: 'D9D9D9' },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D9D9D9' },
        left: { style: BorderStyle.SINGLE, size: 6, color: 'D9D9D9' },
        right: { style: BorderStyle.SINGLE, size: 6, color: 'D9D9D9' },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'EFEFEF' },
        insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      },
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 72, type: WidthType.PERCENTAGE },
              margins: { top: 140, bottom: 140, left: 180, right: 160 },
              children: leftLines,
            }),
            new TableCell({
              width: { size: 28, type: WidthType.PERCENTAGE },
              margins: { top: 140, bottom: 140, left: 120, right: 120 },
              children: rightCellChildren,
            }),
          ],
        }),
      ],
    });

    children.push(cardTable);
    children.push(new Paragraph({ spacing: { after: 180 }, children: [] }));
  });

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = options.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
