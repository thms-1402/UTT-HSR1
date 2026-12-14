import React, { useEffect, useRef, useState } from 'react';
import { UploadOutlined, UserOutlined } from '@ant-design/icons';
import { App as AntdApp, Avatar, Button, Divider, Flex, Input, Modal, Typography } from 'antd';
import googleLogo from '../../images/logo_auth/Google.webp';
import zaloLogo from '../../images/logo_auth/Zalo.png';
import {
  compressImageFileToDataUrl,
  saveUserProfile,
  startUserAccountLink,
  unlinkUserProvider,
} from '../lib/profileHelpers';
import type { AuthenticatedUserProfile } from '../lib/supabase';

interface AntdEditProfileModalProps {
  open: boolean;
  currentUser: AuthenticatedUserProfile | null;
  onClose: () => void;
  onProfileUpdated: (user: AuthenticatedUserProfile) => void;
}

export const AntdEditProfileModal: React.FC<AntdEditProfileModalProps> = ({
  open,
  currentUser,
  onClose,
  onProfileUpdated,
}) => {
  const { message } = AntdApp.useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [zaloPhone, setZaloPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyProvider, setBusyProvider] = useState<'google' | 'zalo' | null>(null);

  useEffect(() => {
    if (!open || !currentUser) return;
    setFullName(currentUser.fullName || '');
    setAvatarUrl(currentUser.avatarUrl || '');
    setZaloPhone('');
  }, [open, currentUser]);

  if (!currentUser) return null;

  const hasGoogle = Boolean(currentUser.googleId);
  const hasZalo = Boolean(currentUser.zaloId);
  const bothLinked = hasGoogle && hasZalo;
  const isBusy = saving || busyProvider !== null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Không thể tải ảnh đại diện.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName || trimmedName.length > 80) {
      message.error('Tên hiển thị phải từ 1 đến 80 ký tự.');
      return;
    }

    setSaving(true);
    try {
      const updated = await saveUserProfile({
        fullName: trimmedName,
        avatarUrl: avatarUrl.trim(),
      });
      onProfileUpdated(updated);
      onClose();
      message.success('Đã cập nhật hồ sơ thành công.');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Cập nhật hồ sơ thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handleUnlink = async (provider: 'google' | 'zalo') => {
    setBusyProvider(provider);
    try {
      const updated = await unlinkUserProvider(provider);
      onProfileUpdated(updated);
      message.success(
        `Đã hủy liên kết tài khoản ${provider === 'google' ? 'Google' : 'Zalo'}.`
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Không thể hủy liên kết.');
    } finally {
      setBusyProvider(null);
    }
  };

  const handleStartLink = async (provider: 'google' | 'zalo') => {
    if (provider === 'zalo' && !zaloPhone.trim()) {
      message.error('Vui lòng nhập số điện thoại trước khi tích hợp Zalo.');
      return;
    }
    setBusyProvider(provider);
    try {
      const url = await startUserAccountLink(provider, {
        phone: provider === 'zalo' ? zaloPhone.trim() : undefined,
        returnTo: '/',
      });
      window.location.assign(url);
    } catch (err) {
      setBusyProvider(null);
      message.error(err instanceof Error ? err.message : 'Không thể tích hợp tài khoản.');
    }
  };

  return (
    <Modal
      title="Chỉnh sửa hồ sơ"
      open={open}
      onCancel={() => {
        if (!isBusy) onClose();
      }}
      footer={null}
      destroyOnHidden
    >
      <form onSubmit={(e) => void handleSave(e)}>
        <Flex vertical gap={14}>
          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              Tên hiển thị
            </Typography.Text>
            <Input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nhập tên hiển thị"
              maxLength={80}
              disabled={isBusy}
            />
          </div>

          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              Ảnh đại diện
            </Typography.Text>
            <Flex align="center" gap={12}>
              <Avatar
                size={52}
                src={avatarUrl || undefined}
                icon={!avatarUrl ? <UserOutlined /> : undefined}
                style={{ flexShrink: 0 }}
              />
              <Flex vertical gap={6} style={{ flex: 1 }}>
                <Flex gap={8} wrap="wrap">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleFileChange(e)}
                  />
                  <Button
                    icon={<UploadOutlined />}
                    size="small"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Chọn ảnh
                  </Button>
                  {avatarUrl && (
                    <Button
                      size="small"
                      disabled={isBusy}
                      onClick={() => setAvatarUrl('')}
                    >
                      Xóa ảnh
                    </Button>
                  )}
                </Flex>
                <Input
                  size="small"
                  value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="Hoặc dán URL ảnh (https://...)"
                  disabled={isBusy}
                />
              </Flex>
            </Flex>
          </div>

          {!currentUser.isTemporary && (
            <>
              <Divider style={{ margin: '4px 0' }} />

              <Flex vertical gap={10}>
                <Typography.Text strong>Liên kết tài khoản</Typography.Text>

                <Flex
                  justify="space-between"
                  align="center"
                  gap={8}
                  wrap="wrap"
                  style={{
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid rgba(128,128,128,0.22)',
                  }}
                >
                  <div>
                    <Flex align="center" gap={6}>
                      <img
                        src={googleLogo}
                        alt=""
                        aria-hidden="true"
                        style={{
                          width: 16,
                          height: 16,
                          objectFit: 'contain',
                          display: 'block',
                          borderRadius: 3,
                        }}
                      />
                      <Typography.Text strong>Google</Typography.Text>
                    </Flex>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {hasGoogle
                        ? currentUser.googleEmail || 'Đã liên kết'
                        : 'Chưa tích hợp'}
                    </Typography.Text>
                  </div>
                  {hasGoogle ? (
                    bothLinked ? (
                      <Button
                        size="small"
                        danger
                        loading={busyProvider === 'google'}
                        disabled={isBusy && busyProvider !== 'google'}
                        onClick={() => void handleUnlink('google')}
                      >
                        Hủy liên kết
                      </Button>
                    ) : (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Cần giữ ít nhất 1 liên kết
                      </Typography.Text>
                    )
                  ) : (
                    <Button
                      size="small"
                      loading={busyProvider === 'google'}
                      disabled={isBusy && busyProvider !== 'google'}
                      onClick={() => void handleStartLink('google')}
                    >
                      Tích hợp Google
                    </Button>
                  )}
                </Flex>

                <Flex
                  justify="space-between"
                  align="center"
                  gap={8}
                  wrap="wrap"
                  style={{
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid rgba(128,128,128,0.22)',
                  }}
                >
                  <div>
                    <Flex align="center" gap={6}>
                      <img
                        src={zaloLogo}
                        alt=""
                        aria-hidden="true"
                        style={{
                          width: 16,
                          height: 16,
                          objectFit: 'contain',
                          display: 'block',
                          borderRadius: 3,
                        }}
                      />
                      <Typography.Text strong>Zalo</Typography.Text>
                    </Flex>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {hasZalo
                        ? currentUser.phone || 'Đã liên kết'
                        : 'Chưa tích hợp'}
                    </Typography.Text>
                  </div>
                  {hasZalo ? (
                    bothLinked ? (
                      <Button
                        size="small"
                        danger
                        loading={busyProvider === 'zalo'}
                        disabled={isBusy && busyProvider !== 'zalo'}
                        onClick={() => void handleUnlink('zalo')}
                      >
                        Hủy liên kết
                      </Button>
                    ) : (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Cần giữ ít nhất 1 liên kết
                      </Typography.Text>
                    )
                  ) : (
                    <Flex align="center" gap={6} wrap="wrap">
                      <Input
                        size="small"
                        style={{ width: 155 }}
                        placeholder="Số điện thoại"
                        value={zaloPhone}
                        disabled={isBusy}
                        onChange={(e) => setZaloPhone(e.target.value)}
                      />
                      <Button
                        size="small"
                        loading={busyProvider === 'zalo'}
                        disabled={isBusy && busyProvider !== 'zalo'}
                        onClick={() => void handleStartLink('zalo')}
                      >
                        Tích hợp Zalo
                      </Button>
                    </Flex>
                  )}
                </Flex>
              </Flex>
            </>
          )}

          <Flex justify="flex-end" gap={8} style={{ marginTop: 4 }}>
            <Button disabled={isBusy} onClick={onClose}>
              Hủy
            </Button>
            <Button type="primary" htmlType="submit" loading={saving} disabled={busyProvider !== null}>
              Lưu thay đổi
            </Button>
          </Flex>
        </Flex>
      </form>
    </Modal>
  );
};
