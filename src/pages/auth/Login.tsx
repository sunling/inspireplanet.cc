import { returnPath } from './returnPath';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Paper,
  Tabs,
  Tab,
  TextField,
  Button,
  Alert,
  CircularProgress,
  Link,
  FormControl,
  FormHelperText,
  Divider,
} from '@mui/material';
import useResponsive from '@/hooks/useResponsive';
import { authApi } from '../../netlify/config';
import { useGlobalSnackbar } from '@/context/app';
import {
  validateEmail,
  validateLength,
  validateRequired,
} from '../../utils/validation';
import { supabaseAuth } from '../../database/supabaseAuth';
import { syncUserAuthFromSession } from '../../utils/user';

const Login: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile } = useResponsive();
  const showSnackbar = useGlobalSnackbar();

  // 从URL参数中获取重定向地址
  const getRedirectUrl = () => {
    const searchParams = new URLSearchParams(location.search);
    return returnPath(searchParams.get('redirect'));
  };

  // 已登录则直接跳转
  useEffect(() => {
    let cancelled = false;
    const redirectIfLoggedIn = async () => {
      const user = await syncUserAuthFromSession();
      if (!cancelled && user) {
        navigate(getRedirectUrl(), { replace: true });
      }
    };
    redirectIfLoggedIn();
    return () => {
      cancelled = true;
    };
  }, []);

  // 状态管理
  const [currentMode, setCurrentMode] = useState<'login' | 'register'>('login');
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
  });
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
  }>({});
  const [loading, setLoading] = useState(false);
  const submitInFlight = useRef(false);
  const [success, setSuccess] = useState('');

  const [pending, setPending] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState('');
  const [warning, setWarning] = useState('');

  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  const awaitConfirmation = (sent: boolean) => {
    localStorage.setItem('redirectAfterLogin', getRedirectUrl());
    setPending(formData.email.trim().toLowerCase());
    setFormData((prev) => ({ ...prev, password: '' }));
    setWarning('');
    setNotice('');
    if (sent) setSeconds(60);
  };

  const resend = async () => {
    if (seconds || submitInFlight.current) return;
    submitInFlight.current = true;
    setLoading(true);
    setWarning('');
    setNotice('');
    try {
      const error = await authApi.resendConfirmation(pending);
      if (!error || error.statusCode === 429) setSeconds(60);
      if (error)
        setWarning(
          error.statusCode === 429
            ? '发送次数过多，请稍后再试。'
            : '暂时无法发送，请稍后重试。'
        );
      else setNotice('已提交重发请求，请查收最新邮件。');
    } catch {
      setWarning('网络连接失败，请稍后重试。');
    } finally {
      submitInFlight.current = false;
      setLoading(false);
    }
  };

  // 切换登录/注册模式
  const switchTab = (mode: 'login' | 'register') => {
    setCurrentMode(mode);
    setFormErrors({});
    setSuccess('');
  };

  // 更新表单数据
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));

    // 清除对应字段的错误信息
    if (formErrors[name as keyof typeof formErrors]) {
      setFormErrors((prev) => ({
        ...prev,
        [name]: undefined,
      }));
    }
  };

  // 表单验证 - 使用工具函数
  const validateForm = (): boolean => {
    const errors: typeof formErrors = {};
    let isValid = true;

    // 验证邮箱
    if (!validateRequired(formData.email)) {
      errors.email = '请输入邮箱地址';
      isValid = false;
    } else if (!validateEmail(formData.email)) {
      errors.email = '请输入有效的邮箱地址';
      isValid = false;
    }

    // 验证密码
    if (!validateRequired(formData.password)) {
      errors.password = '请输入密码';
      isValid = false;
    } else if (!validateLength(formData.password, 6, 50)) {
      errors.password = '密码长度至少为6位';
      isValid = false;
    }

    if (currentMode === 'register') {
      if (!formData.name) {
        errors.name = '请输入姓名';
        isValid = false;
      }
    }

    setFormErrors(errors);
    return isValid;
  };

  // 处理表单提交
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // State updates are asynchronous, so a ref is needed to block rapid double submits.
    if (submitInFlight.current) return;

    // 清除之前的成功消息
    setSuccess('');

    if (!validateForm()) {
      // 滚动到第一个错误字段
      const firstErrorField = Object.keys(formErrors)[0];
      if (firstErrorField) {
        const element = document.getElementById(firstErrorField);
        element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    submitInFlight.current = true;
    setLoading(true);

    try {
      let response;

      if (currentMode === 'login') {
        // 使用统一API封装进行登录
        response = await authApi.login(formData.email, formData.password);
      } else {
        // 使用统一API封装进行注册
        response = await authApi.register({
          name: formData.name,
          email: formData.email,
          password: formData.password,
        });
      }

      if (currentMode === 'login' && response.statusCode === 403) {
        awaitConfirmation(false);
        return;
      }
      if (currentMode === 'register' && response.statusCode === 429) {
        setSeconds(60);
        showSnackbar.error(
          '发送过于频繁，请稍后再试。若已注册，请先查收验证邮件或切换到登录。'
        );
        return;
      }
      if (!response.success) {
        throw new Error(response.error || '操作失败');
      }

      setSuccess(
        response.message || (currentMode === 'login' ? '登录成功' : '注册成功')
      );

      if (currentMode === 'register' && !response.data?.token) {
        awaitConfirmation(true);
        return;
      }

      localStorage.removeItem('redirectAfterLogin');
      // 延迟跳转，让用户看到成功消息
      setTimeout(() => {
        try {
          navigate(getRedirectUrl());
        } catch (err) {
          navigate('/cards');
        }
      }, 800);
    } catch (error: any) {
      console.error('认证错误:', error);
      showSnackbar.error(error.message || '网络错误，请检查网络连接后重试');
    } finally {
      submitInFlight.current = false;
      setLoading(false);
    }
  };

  if (pending)
    return (
      <Container maxWidth="sm" sx={{ py: 8 }}>
        <Paper sx={{ p: { xs: 3, sm: 5 }, display: 'grid', gap: 2 }}>
          <Typography variant="h5" component="h1">
            请验证邮箱
          </Typography>
          <Typography sx={{ overflowWrap: 'anywhere' }}>
            请打开 <strong>{pending}</strong>{' '}
            收到的最新验证邮件，点击确认链接完成登录。
          </Typography>
          <Typography color="text.secondary">
            没找到邮件？请检查垃圾邮件和邮箱拼写。若在其他浏览器完成验证，请回到这里登录。
          </Typography>
          {warning && <Alert severity="warning">{warning}</Alert>}
          {notice && <Alert severity="success">{notice}</Alert>}
          <Button
            variant="contained"
            disabled={loading || seconds > 0}
            onClick={resend}
          >
            {loading
              ? '正在发送…'
              : seconds
                ? seconds + ' 秒后可重新发送'
                : '重新发送验证邮件'}
          </Button>
          <Button
            disabled={loading}
            onClick={() => {
              setPending('');
              switchTab('login');
            }}
          >
            已验证，返回登录
          </Button>
          <Button
            disabled={loading}
            onClick={() => {
              setPending('');
              switchTab('register');
            }}
          >
            修改注册邮箱
          </Button>
        </Paper>
      </Container>
    );

  return (
    <Box
      sx={{
        minHeight: '100vh',
        py: 8,
        background: 'var(--gradient-primary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Container maxWidth="sm">
        <Paper
          elevation={3}
          sx={{
            p: 4,
            borderRadius: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(10px)',
          }}
        >
          <Typography
            variant="h4"
            component="h1"
            sx={{
              textAlign: 'center',
              mb: 4,
              color: 'var(--primary)',
              fontWeight: 'bold',
            }}
          >
            账户访问
          </Typography>

          <Tabs
            value={currentMode}
            onChange={(_, newValue) => switchTab(newValue)}
            centered
            sx={{
              mb: 4,
              '& .MuiTab-root': {
                textTransform: 'none',
                fontSize: '1.1rem',
              },
              '& .Mui-selected': {
                fontWeight: 'bold',
                color: 'var(--primary)',
              },
              '& .MuiTabs-indicator': {
                backgroundColor: 'var(--primary)',
              },
            }}
          >
            <Tab value="login" label="登录" />
            <Tab value="register" label="注册" />
          </Tabs>

          {success && (
            <Alert severity="success" sx={{ mb: 3 }}>
              {success}
            </Alert>
          )}

          <form onSubmit={handleSubmit}>
            {currentMode === 'register' && (
              <FormControl fullWidth margin="normal" error={!!formErrors.name}>
                <TextField
                  label="姓名"
                  id="name"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  placeholder="请输入您的姓名"
                  required
                  variant="outlined"
                  size={isMobile ? 'small' : 'medium'}
                />
                {formErrors.name && (
                  <FormHelperText>{formErrors.name}</FormHelperText>
                )}
              </FormControl>
            )}

            <FormControl fullWidth margin="normal" error={!!formErrors.email}>
              <TextField
                label="邮箱"
                id="email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleInputChange}
                placeholder="请输入邮箱地址"
                required
                variant="outlined"
                size={isMobile ? 'small' : 'medium'}
              />
              {formErrors.email && (
                <FormHelperText>{formErrors.email}</FormHelperText>
              )}
            </FormControl>

            <FormControl
              fullWidth
              margin="normal"
              error={!!formErrors.password}
            >
              <TextField
                label="密码"
                id="password"
                name="password"
                type="password"
                value={formData.password}
                onChange={handleInputChange}
                placeholder="请输入密码"
                required
                variant="outlined"
                size={isMobile ? 'small' : 'medium'}
                helperText={formErrors.password || '密码长度至少为6位'}
              />
            </FormControl>

            <Button
              fullWidth
              type="submit"
              variant="contained"
              color="primary"
              disabled={loading || (currentMode === 'register' && seconds > 0)}
              sx={{
                mt: 4,
                py: 1.5,
                fontSize: '1rem',
                fontWeight: 'bold',
                '&:hover': {
                  backgroundColor: '#5a67d8',
                },
              }}
            >
              {loading ? (
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 1,
                  }}
                >
                  <CircularProgress size={20} color="inherit" />
                  处理中...
                </Box>
              ) : currentMode === 'login' ? (
                '登录'
              ) : seconds ? (
                seconds + ' 秒后可注册'
              ) : (
                '注册'
              )}
            </Button>
          </form>

          <Box sx={{ mt: 3 }}>
            <Divider sx={{ mb: 2 }}>
              <Typography variant="body2" color="text.secondary">
                或
              </Typography>
            </Divider>
            <Button
              fullWidth
              variant="outlined"
              onClick={() => {
                // 保存重定向URL到localStorage，供OAuth回调使用
                localStorage.setItem('redirectAfterLogin', getRedirectUrl());
                supabaseAuth.auth.signInWithOAuth({
                  provider: 'google',
                  options: {
                    redirectTo: `${window.location.origin}/auth/callback`,
                  },
                });
              }}
              sx={{
                py: 1.5,
                fontSize: '1rem',
                borderColor: '#dadce0',
                color: '#3c4043',
                '&:hover': { borderColor: '#bbb', bgcolor: '#f8f9fa' },
                display: 'flex',
                gap: 1.5,
              }}
            >
              <img
                src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
                alt="Google"
                width={20}
                height={20}
              />
              使用 Google 账号登录
            </Button>
          </Box>

          <Box sx={{ mt: 4, textAlign: 'center' }}>
            <Link
              href="/"
              variant="body2"
              sx={{
                color: 'blue',
                textDecoration: 'none',
                '&:hover': { textDecoration: 'underline' },
              }}
            >
              返回首页
            </Link>
            <span style={{ color: '#ccc', margin: '0 8px' }}>|</span>
            <Link
              href="/forgot-password"
              variant="body2"
              sx={{
                color: 'blue',
                textDecoration: 'none',
                '&:hover': { textDecoration: 'underline' },
              }}
            >
              忘记密码
            </Link>
          </Box>
        </Paper>
      </Container>
    </Box>
  );
};

export default Login;
