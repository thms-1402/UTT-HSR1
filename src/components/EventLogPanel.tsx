import React from 'react';
import { DeleteOutlined, HistoryOutlined } from '@ant-design/icons';
import { Button, Card, Space, Table, Tag, Typography, theme } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { TranslationPack } from '../i18n/translations';
import type { EventLogEntry, SignalAspect } from '../types/signalling';

interface EventLogPanelProps {
  t: TranslationPack;
  logs: EventLogEntry[];
  onClear: () => void;
}

const ASPECT_TAG: Record<SignalAspect, 'success' | 'warning' | 'error'> = {
  safe: 'success',
  risk: 'warning',
  danger: 'error',
};

export const EventLogPanel: React.FC<EventLogPanelProps> = ({ t, logs, onClear }) => {
  const { token } = theme.useToken();

  const columns: ColumnsType<EventLogEntry> = [
    {
      title: t.table.time,
      dataIndex: 'timestamp',
      key: 'timestamp',
      width: 90,
      render: (val: string) => (
        <Typography.Text type="secondary" className="hsr-tabular" style={{ fontSize: 12 }}>
          {val}
        </Typography.Text>
      ),
    },
    {
      title: t.table.level,
      dataIndex: 'aspect',
      key: 'aspect',
      width: 100,
      render: (aspect: SignalAspect) => (
        <Tag color={ASPECT_TAG[aspect]} style={{ margin: 0 }}>
          {t.aspectNames[aspect]}
        </Tag>
      ),
    },
    {
      title: t.table.event,
      dataIndex: 'message',
      key: 'message',
      render: (msg: string) => <Typography.Text style={{ fontSize: 12.5 }}>{msg}</Typography.Text>,
    },
    {
      title: t.table.telemetry,
      key: 'telemetry',
      width: 145,
      render: (_, record) => (
        <Typography.Text className="hsr-tabular" style={{ fontSize: 12 }}>
          {`${Math.round(record.speedKmh)} km/h${
            record.distanceCm !== null ? `. ${record.distanceCm.toFixed(1)} cm` : ''
          }`}
        </Typography.Text>
      ),
    },
  ];

  return (
    <Card
      className="hsr-card-wrap-head"
      title={
        <Space size={8}>
          <HistoryOutlined style={{ color: token.colorPrimary }} />
          <span>{t.eventLogTitle}</span>
          <Tag className="hsr-tabular" style={{ margin: 0 }}>
            {logs.length}
          </Tag>
        </Space>
      }
      extra={
        <Button
          size="small"
          icon={<DeleteOutlined />}
          onClick={onClear}
          disabled={logs.length === 0}
        >
          {t.actions.clearLogs}
        </Button>
      }
    >
      <Table
        size="small"
        rowKey="id"
        columns={columns}
        dataSource={logs}
        pagination={{ pageSize: 5, hideOnSinglePage: true, size: 'small' }}
        scroll={{ x: 520 }}
      />
    </Card>
  );
};
