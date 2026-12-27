import { returnPath } from './returnPath';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, CircularProgress, Typography } from '@mui/material';
import { supabaseAuth } from '../../database/supabaseAuth';
import { http } from '../../netlify/config/http';
import { setUserAuth } from '../../utils/user';
import { UserInfo } from '../../netlify/types';

const AuthCallback: React.FC = () => {
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    const handleCallback = async () => {
      const params = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash?.slice(1));
      if (params.has('error') || hash.has('error')) {
        setError(
          '此链接可能已过期或已使用，请返回登录。输入邮箱和密码后，若仍需验证，可重新发送邮件。'
        );
        return;
      }
      // Exchange the OAuth code for a session (PKCE flow)
      const code = new URLSearchParams(window.location.search).get('code');
      if (code) {
        const { error: exchangeError } =
          await supabaseAuth.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          console.error('Code exchange error:', exchangeError);
          setError('验证链接失效，请返回登录后重试。');
          return;
        }
      }

      const {
        data: { session },
        error: sessionError,
      } = await supabaseAuth.auth.getSession();

      if (sessionError || !session) {
        setError('登录失败，请重试');
        return;
      }

      const token = session.access_token;
      // getProfile provisions a missing profile from the verified server identity.
      const res = await http.post<{ user: UserInfo }>(
        '/auth',
        'getProfile',
        {},
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.success || !res.data?.user) {
        setError('读取用户资料失败，请重试登录');
        return;
      }
      setUserAuth(token, res.data.user);

      // 获取之前保存的重定向URL，默认跳转到/cards
      const redirectUrl = returnPath(
        localStorage.getItem('redirectAfterLogin')
      );
      localStorage.removeItem('redirectAfterLogin');
      navigate(redirectUrl, { replace: true });
    };

    handleCallback().catch(() => setError('登录未完成，请检查网络并重试。'));
  }, [navigate]);

  if (error) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '100vh',
        }}
      >
        <Typography color="error">
          {error}{' '}
          <a
            href={
              '/login?redirect=' +
              encodeURIComponent(
                returnPath(localStorage.getItem('redirectAfterLogin'))
              )
            }
          >
            返回登录
          </a>
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100vh',
        gap: 2,
      }}
    >
      <CircularProgress />
      <Typography color="text.secondary">正在登录...</Typography>
    </Box>
  );
};

export default AuthCallback;
