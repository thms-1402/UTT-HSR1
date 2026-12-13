import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftOutlined,
  LogoutOutlined,
  MailOutlined,
  MoonOutlined,
  PlusOutlined,
  ReloadOutlined,
  SendOutlined,
  SunOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Avatar,
  Button,
  Card,
  Col,
  Divider,
  Empty,
  Flex,
  Form,
  Input,
  Layout,
  Modal,
  Row,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import logoColourised from '../../logo_utt/colourised.webp';
import logoWhite from '../../logo_utt/White.webp';
import {
  type AuthenticatedUserProfile,
  type UserRole,
} from '../lib/supabase';

export type TicketStatus = 'open' | 'in_progress' | 'answered' | 'closed';
export type TicketCategory = 'technical' | 'account' | 'simulation' | 'other';

export interface TicketReplyItem {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name: string;
  author_role: UserRole;
  message: string;
  created_at: string;
}

export interface SupportTicketItem {
  id: string;
  ticket_code: string;
  user_id: string;
  username: string;
  user_name: string;
  subject: string;
  category: TicketCategory;
  description: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
  replies: TicketReplyItem[];
}

interface TicketPageProps {
  isDark: boolean;
  onThemeChange: (dark: boolean) => void;
  currentUser: AuthenticatedUserProfile | null;
  signingOut: boolean;
  onSignOut: () => void;
  onBackToApp: () => void;
  onUnauthorized?: () => void;
}

const STATUS_META: Record<TicketStatus, { label: string; color: string }> = {
  open: { label: 'Đang chờ', color: 'blue' },
  in_progress: { label: 'Đang xử lý', color: 'processing' },
  answered: { label: 'Đã trả lời', color: 'success' },
  closed: { label: 'Đã đóng', color: 'default' },
};

const CATEGORY_LABEL: Record<TicketCategory, string> = {
  technical: 'Kỹ thuật',
  account: 'Tài khoản',
  simulation: 'Mô phỏng',
  other: 'Khác',
};

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const TicketPage: React.FC<TicketPageProps> = ({
  isDark,
  onThemeChange,
  currentUser,
  signingOut,
  onSignOut,
  onBackToApp,
  onUnauthorized,
}) => {
  const { message } = AntdApp.useApp();
  const { token } = theme.useToken();

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>(currentUser?.role || 'normal');
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm] = Form.useForm<{
    subject: string;
    category: TicketCategory;
    description: string;
  }>();

  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setSchemaMissing(null);
    try {
      const res = await fetch('/api/tickets', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        message.error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        code?: string;
        error?: string;
        role?: UserRole;
        tickets?: SupportTicketItem[];
      };

      if (!res.ok) {
        if (data.code === 'SCHEMA_NOT_INITIALIZED') {
          setSchemaMissing(data.error || 'Chưa khởi tạo bảng dữ liệu trên Supabase.');
          setTickets([]);
          return;
        }
        throw new Error(data.error || 'Không thể tải danh sách yêu cầu.');
      }

      if (data.role === 'admin' || data.role === 'normal') {
        setRole(data.role);
      }
      const nextTickets = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(nextTickets);
      setSelectedId((prev) => {
        if (prev && nextTickets.some((t) => t.id === prev)) return prev;
        return nextTickets[0]?.id ?? null;
      });
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Lỗi tải hòm thư.');
    } finally {
      setLoading(false);
    }
  }, [message, onUnauthorized]);

  useEffect(() => {
    document.title = 'Hòm thư hỗ trợ — UTT HSR';
    void loadTickets();
  }, [loadTickets]);

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [statusFilter, tickets]);

  const selectedTicket = useMemo(() => {
    return (
      filteredTickets.find((t) => t.id === selectedId) ||
      tickets.find((t) => t.id === selectedId) ||
      null
    );
  }, [filteredTickets, selectedId, tickets]);

  const handleCreateTicket = async (values: {
    subject: string;
    category: TicketCategory;
    description: string;
  }) => {
    setCreating(true);
    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(values),
      });
      if (res.status === 401) {
        message.error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        code?: string;
        error?: string;
        ticket?: SupportTicketItem;
      };
      if (!res.ok || !data.ticket) {
        if (data.code === 'SCHEMA_NOT_INITIALIZED') {
          setSchemaMissing(data.error || 'Chưa khởi tạo bảng dữ liệu trên Supabase.');
        }
        throw new Error(data.error || 'Không thể tạo yêu cầu hỗ trợ.');
      }

      const created = data.ticket;
      setTickets((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setStatusFilter('all');
      setCreateOpen(false);
      createForm.resetFields();
      message.success(`Đã gửi yêu cầu ${created.ticket_code}.`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Không thể tạo yêu cầu.');
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async () => {
    if (!selectedTicket || !replyText.trim()) return;
    setReplying(true);
    try {
      const res = await fetch('/api/tickets/reply', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ticketId: selectedTicket.id,
          message: replyText.trim(),
        }),
      });
      if (res.status === 401) {
        message.error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        reply?: TicketReplyItem;
        status?: TicketStatus;
      };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Không thể gửi phản hồi.');
      }

      const newReply = data.reply;
      const nextStatus = data.status || selectedTicket.status;
      setTickets((prev) =>
        prev.map((t) =>
          t.id === selectedTicket.id
            ? {
                ...t,
                status: nextStatus,
                updated_at: newReply.created_at,
                replies: [...t.replies, newReply],
              }
            : t
        )
      );
      setReplyText('');
      message.success('Đã gửi phản hồi.');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Gửi phản hồi thất bại.');
    } finally {
      setReplying(false);
    }
  };

  const handleStatusChange = async (nextStatus: TicketStatus) => {
    if (!selectedTicket) return;
    setUpdatingStatus(true);
    try {
      const res = await fetch('/api/tickets/status', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ticketId: selectedTicket.id,
          status: nextStatus,
        }),
      });
      if (res.status === 401) {
        message.error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as { error?: string; status?: TicketStatus };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật trạng thái.');
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === selectedTicket.id
            ? { ...t, status: nextStatus, updated_at: new Date().toISOString() }
            : t
        )
      );
      message.success(`Đã cập nhật trạng thái: ${STATUS_META[nextStatus].label}`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Cập nhật trạng thái thất bại.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <Layout style={{ minHeight: '100vh', background: token.colorBgLayout }}>
      <header
        className="hsr-topbar"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          background: token.colorBgContainer,
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <div className="hsr-topbar-inner">
          <div className="hsr-topbar-brand">
            <img
              src={isDark ? logoWhite : logoColourised}
              alt="Logo"
              className="hsr-topbar-logo"
            />
            <Divider orientation="vertical" className="hsr-topbar-divider" />
            <Space size={8} align="center" wrap>
              <MailOutlined style={{ fontSize: 16, color: token.colorPrimary }} />
              <Typography.Text strong className="hsr-topbar-title">
                Hòm thư hỗ trợ
              </Typography.Text>
              <Tag color={role === 'admin' ? 'gold' : 'blue'}>
                {role === 'admin' ? 'Admin' : 'Người dùng'}
              </Tag>
            </Space>
          </div>

          <div className="hsr-topbar-actions">
            <Space size={8}>
              <Button icon={<ArrowLeftOutlined />} onClick={onBackToApp}>
                Quay lại mô phỏng
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                disabled={Boolean(schemaMissing)}
                onClick={() => setCreateOpen(true)}
              >
                Tạo yêu cầu mới
              </Button>
            </Space>

            <Segmented
              value={isDark ? 'dark' : 'light'}
              onChange={(val) => onThemeChange(val === 'dark')}
              options={[
                {
                  icon: <SunOutlined aria-label="Sáng" />,
                  value: 'light',
                  tooltip: 'Sáng',
                },
                {
                  icon: <MoonOutlined aria-label="Tối" />,
                  value: 'dark',
                  tooltip: 'Tối',
                },
              ]}
            />

            {currentUser && (
              <Space size={6} align="center">
                <Tooltip title={`${currentUser.fullName} (${currentUser.username})`}>
                  <Avatar
                    size={28}
                    src={currentUser.avatarUrl || undefined}
                    icon={!currentUser.avatarUrl ? <UserOutlined /> : undefined}
                  />
                </Tooltip>
                <Button
                  icon={<LogoutOutlined />}
                  loading={signingOut}
                  onClick={onSignOut}
                >
                  Đăng xuất
                </Button>
              </Space>
            )}
          </div>
        </div>
      </header>

      <Layout.Content className="hsr-main-content">
        <Flex vertical gap={16}>
          {schemaMissing && (
            <Alert
              type="warning"
              showIcon
              title="Cần khởi tạo bảng dữ liệu Supabase"
              description={
                <div>
                  <div>{schemaMissing}</div>
                  <div style={{ marginTop: 6 }}>
                    Mở <strong>Supabase Dashboard → SQL Editor</strong> và chạy nội dung tệp{' '}
                    <code>supabase/schema.sql</code> trong mã nguồn dự án, sau đó bấm tải lại.
                  </div>
                </div>
              }
              action={
                <Button size="small" icon={<ReloadOutlined />} onClick={() => void loadTickets()}>
                  Kiểm tra lại
                </Button>
              }
            />
          )}

          <Row gutter={[16, 16]} align="stretch">
            <Col xs={24} lg={9}>
              <Card
                title={
                  <Flex align="center" justify="space-between" gap={8}>
                    <span>
                      {role === 'admin' ? 'Tất cả yêu cầu' : 'Yêu cầu của tôi'} (
                      {filteredTickets.length})
                    </span>
                    <Button
                      size="small"
                      icon={<ReloadOutlined />}
                      loading={loading}
                      onClick={() => void loadTickets()}
                    >
                      Làm mới
                    </Button>
                  </Flex>
                }
                styles={{ body: { padding: 12 } }}
              >
                <Flex vertical gap={12}>
                  <Segmented
                    block
                    size="small"
                    value={statusFilter}
                    onChange={(val) => setStatusFilter(val as 'all' | TicketStatus)}
                    options={[
                      { label: 'Tất cả', value: 'all' },
                      { label: 'Đang chờ', value: 'open' },
                      { label: 'Xử lý', value: 'in_progress' },
                      { label: 'Đã trả lời', value: 'answered' },
                      { label: 'Đã đóng', value: 'closed' },
                    ]}
                  />

                  {loading ? (
                    <Flex justify="center" style={{ padding: 36 }}>
                      <Spin size="medium" />
                    </Flex>
                  ) : filteredTickets.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="Chưa có yêu cầu hỗ trợ nào"
                    >
                      {!schemaMissing && (
                        <Button
                          type="primary"
                          icon={<PlusOutlined />}
                          onClick={() => setCreateOpen(true)}
                        >
                          Tạo yêu cầu đầu tiên
                        </Button>
                      )}
                    </Empty>
                  ) : (
                    <Flex vertical gap={8}>
                      {filteredTickets.map((item) => {
                        const isSelected = selectedTicket?.id === item.id;
                        const statusInfo = STATUS_META[item.status];
                        return (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedId(item.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedId(item.id);
                              }
                            }}
                            style={{
                              padding: '10px 12px',
                              borderRadius: 8,
                              cursor: 'pointer',
                              border: `1px solid ${
                                isSelected ? token.colorPrimary : token.colorBorderSecondary
                              }`,
                              background: isSelected
                                ? token.colorPrimaryBg
                                : token.colorBgContainer,
                              transition: 'border-color 0.15s ease, background 0.15s ease',
                            }}
                          >
                            <Flex justify="space-between" align="center" gap={8}>
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {item.ticket_code}
                              </Typography.Text>
                              <Tag color={statusInfo.color} style={{ marginInlineEnd: 0 }}>
                                {statusInfo.label}
                              </Tag>
                            </Flex>
                            <Typography.Text
                              strong
                              ellipsis
                              style={{ display: 'block', marginTop: 4, fontSize: 14 }}
                            >
                              {item.subject}
                            </Typography.Text>
                            <Flex
                              justify="space-between"
                              align="center"
                              style={{ marginTop: 6 }}
                              gap={8}
                            >
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {CATEGORY_LABEL[item.category]} · {item.replies.length} phản hồi
                              </Typography.Text>
                              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                                {formatDateTime(item.updated_at)}
                              </Typography.Text>
                            </Flex>
                            {role === 'admin' && (
                              <Typography.Text
                                type="secondary"
                                style={{ fontSize: 11.5, display: 'block', marginTop: 2 }}
                              >
                                Người gửi: {item.user_name || item.username} ({item.username})
                              </Typography.Text>
                            )}
                          </div>
                        );
                      })}
                    </Flex>
                  )}
                </Flex>
              </Card>
            </Col>

            <Col xs={24} lg={15}>
              <Card style={{ height: '100%' }}>
                {!selectedTicket ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="Chọn một yêu cầu bên trái để xem chi tiết và phản hồi"
                    style={{ padding: '48px 0' }}
                  />
                ) : (
                  <Flex vertical gap={16}>
                    <Flex justify="space-between" align="flex-start" wrap="wrap" gap={12}>
                      <div>
                        <Space size={8} wrap>
                          <Tag>{selectedTicket.ticket_code}</Tag>
                          <Tag>{CATEGORY_LABEL[selectedTicket.category]}</Tag>
                          <Tag color={STATUS_META[selectedTicket.status].color}>
                            {STATUS_META[selectedTicket.status].label}
                          </Tag>
                        </Space>
                        <Typography.Title level={4} style={{ margin: '8px 0 4px' }}>
                          {selectedTicket.subject}
                        </Typography.Title>
                        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                          Gửi lúc {formatDateTime(selectedTicket.created_at)}
                          {role === 'admin'
                            ? ` · Người gửi: ${selectedTicket.user_name || selectedTicket.username} (${selectedTicket.username})`
                            : ''}
                        </Typography.Text>
                      </div>

                      {role === 'admin' ? (
                        <Select
                          value={selectedTicket.status}
                          loading={updatingStatus}
                          style={{ minWidth: 150 }}
                          onChange={(val) => void handleStatusChange(val)}
                          options={[
                            { label: 'Đang chờ', value: 'open' },
                            { label: 'Đang xử lý', value: 'in_progress' },
                            { label: 'Đã trả lời', value: 'answered' },
                            { label: 'Đã đóng', value: 'closed' },
                          ]}
                        />
                      ) : selectedTicket.status !== 'closed' ? (
                        <Button
                          loading={updatingStatus}
                          onClick={() => void handleStatusChange('closed')}
                        >
                          Đóng yêu cầu
                        </Button>
                      ) : (
                        <Button
                          loading={updatingStatus}
                          onClick={() => void handleStatusChange('open')}
                        >
                          Mở lại yêu cầu
                        </Button>
                      )}
                    </Flex>

                    <div
                      style={{
                        padding: 14,
                        borderRadius: 8,
                        background: token.colorFillAlter,
                        border: `1px solid ${token.colorBorderSecondary}`,
                        whiteSpace: 'pre-wrap',
                        lineHeight: 1.6,
                      }}
                    >
                      {selectedTicket.description}
                    </div>

                    <Divider style={{ margin: '4px 0' }} />

                    <Typography.Text strong>
                      Trao đổi & Phản hồi ({selectedTicket.replies.length})
                    </Typography.Text>

                    {selectedTicket.replies.length === 0 ? (
                      <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                        Chưa có phản hồi nào.
                      </Typography.Text>
                    ) : (
                      <Flex vertical gap={10}>
                        {selectedTicket.replies.map((rep) => {
                          const isAdminReply = rep.author_role === 'admin';
                          return (
                            <div
                              key={rep.id}
                              style={{
                                padding: '10px 14px',
                                borderRadius: 8,
                                border: `1px solid ${
                                  isAdminReply
                                    ? token.colorWarningBorder
                                    : token.colorBorderSecondary
                                }`,
                                background: isAdminReply
                                  ? token.colorWarningBg
                                  : token.colorBgContainer,
                              }}
                            >
                              <Flex justify="space-between" align="center" gap={8} wrap="wrap">
                                <Space size={6}>
                                  <Typography.Text strong style={{ fontSize: 13 }}>
                                    {rep.author_name}
                                  </Typography.Text>
                                  <Tag color={isAdminReply ? 'gold' : 'default'}>
                                    {isAdminReply ? 'Admin' : 'Người dùng'}
                                  </Tag>
                                </Space>
                                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                  {formatDateTime(rep.created_at)}
                                </Typography.Text>
                              </Flex>
                              <div
                                style={{
                                  marginTop: 6,
                                  whiteSpace: 'pre-wrap',
                                  lineHeight: 1.55,
                                  fontSize: 13.5,
                                }}
                              >
                                {rep.message}
                              </div>
                            </div>
                          );
                        })}
                      </Flex>
                    )}

                    {(role === 'admin' || selectedTicket.status !== 'closed') && (
                      <Flex vertical gap={8} style={{ marginTop: 4 }}>
                        <Input.TextArea
                          rows={3}
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Nhập nội dung phản hồi..."
                          maxLength={4000}
                          disabled={replying}
                        />
                        <Flex justify="flex-end">
                          <Button
                            type="primary"
                            icon={<SendOutlined />}
                            loading={replying}
                            disabled={!replyText.trim()}
                            onClick={() => void handleSendReply()}
                          >
                            Gửi phản hồi
                          </Button>
                        </Flex>
                      </Flex>
                    )}
                  </Flex>
                )}
              </Card>
            </Col>
          </Row>
        </Flex>
      </Layout.Content>

      <Modal
        title="Tạo yêu cầu hỗ trợ mới"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          form={createForm}
          layout="vertical"
          initialValues={{ category: 'technical' }}
          onFinish={(values) => void handleCreateTicket(values)}
        >
          <Form.Item
            label="Tiêu đề"
            name="subject"
            rules={[
              { required: true, message: 'Vui lòng nhập tiêu đề yêu cầu' },
              { min: 3, message: 'Tiêu đề tối thiểu 3 ký tự' },
            ]}
          >
            <Input placeholder="Ví dụ: Lỗi không kết nối được phần cứng ESP32" maxLength={140} />
          </Form.Item>

          <Form.Item label="Phân loại" name="category" rules={[{ required: true }]}>
            <Select
              options={[
                { label: 'Kỹ thuật', value: 'technical' },
                { label: 'Tài khoản', value: 'account' },
                { label: 'Mô phỏng', value: 'simulation' },
                { label: 'Khác', value: 'other' },
              ]}
            />
          </Form.Item>

          <Form.Item
            label="Nội dung chi tiết"
            name="description"
            rules={[
              { required: true, message: 'Vui lòng mô tả chi tiết vấn đề' },
              { min: 5, message: 'Nội dung tối thiểu 5 ký tự' },
            ]}
          >
            <Input.TextArea
              rows={4}
              placeholder="Mô tả chi tiết tình trạng bạn đang gặp..."
              maxLength={4000}
            />
          </Form.Item>

          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setCreateOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={creating}>
              Gửi yêu cầu
            </Button>
          </Flex>
        </Form>
      </Modal>
    </Layout>
  );
};
