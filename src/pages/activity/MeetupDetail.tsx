import { useState, useEffect } from 'react';
import './MeetupDetail.css';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import {
  meetupsApi,
  rsvpApi,
  episodesApi,
  speakerSignupsApi,
  surveyApi,
} from '../../netlify/config';
import { MeetupStatus, Participant, Survey } from '../../netlify/types';
import { MeetupEpisode } from '../../netlify/functions/episodes';
import { SpeakerSignup } from '../../netlify/functions/speakerSignups';
import { isOrganizer } from '../../utils/user';
import {
  getNextOccurrence,
  getEpisodeNumber,
  nextUTCOccurrenceDateStr,
} from '../../utils/recurring';
import dayjs from 'dayjs';
import QuestionRenderer from '../../components/QuestionRenderer';
import SpeakerGroupDialog from '../../components/SpeakerGroupDialog';
import { getCurrentRoundtableDate } from '../../utils/meetupRoundtable';

import {
  Box,
  Container,
  Typography,
  Button,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Chip,
  Avatar,
  CircularProgress,
  Card,
  IconButton,
  Tooltip,
  Grid,
  Menu,
  MenuItem,
} from '@mui/material';
import MeetupFeedback from '../../components/MeetupFeedback';
import EditIcon from '@mui/icons-material/Edit';
import { Close as CloseIcon } from '@mui/icons-material';
import { QRCodeSVG as QRCode } from 'qrcode.react';

import ErrorCard from '../../components/ErrorCard';
import Loading from '../../components/Loading';
import Empty from '../../components/Empty';
import { useGlobalSnackbar } from '../../context/app';
import { Meetup, MeetupLabelMap } from '../../netlify/functions/meetup';
import {
  getUserId,
  getUserInfo,
  isUserLoggedIn,
  isMeetupOwner,
} from '../../utils/user';
import { hasQuestionValue } from '../../utils/meetup';
import { hasMeetupEpisodes } from '../../utils/meetupParticipantCount';

const MeetupDetail: React.FC = () => {
  const [activeSection, setActiveSection] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  // 从查询参数中获取id
  const getMeetupId = () => {
    const searchParams = new URLSearchParams(location.search);
    return searchParams.get('id');
  };

  const showSnackbar = useGlobalSnackbar();

  const [meetup, setMeetup] = useState<Meetup | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCurrentUserRSVPed, setIsCurrentUserRSVPed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isActionLoading, setIsActionLoading] = useState(false);

  // 期次状态
  const [episode, setEpisode] = useState<MeetupEpisode | null>(null);
  // 分享报名状态
  const [speakerSignups, setSpeakerSignups] = useState<SpeakerSignup[]>([]);
  const [showSpeakerForm, setShowSpeakerForm] = useState(false);
  const [showSpeakerGroup, setShowSpeakerGroup] = useState(false);
  const [speakerForm, setSpeakerForm] = useState({
    name: '',
    email: '',
    topic: '',
    duration: '',
  });
  const [speakerSubmitting, setSpeakerSubmitting] = useState(false);
  const [showEpisodeEditor, setShowEpisodeEditor] = useState(false);
  const [episodeThemeInput, setEpisodeThemeInput] = useState('');
  const [episodeDescInput, setEpisodeDescInput] = useState('');
  const [episodeSaving, setEpisodeSaving] = useState(false);

  const sectionItems = [
    { id: 0, label: '概览', title: '活动概览' },
    { id: 1, label: '介绍', title: '活动介绍' },
    ...(meetup?.feedback_images?.length
      ? [{ id: 3, label: '回顾', title: '往期活动反馈' }]
      : []),
    ...(meetup?.is_recurring && episode && speakerSignups.length > 0
      ? [{ id: 4, label: '分享者', title: '本期分享者' }]
      : []),
    { id: 2, label: '组织者', title: '组织者' },
  ];

  // 模态框状态
  const [showRSVPDialog, setShowRSVPDialog] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [showFollowModal, setShowFollowModal] = useState(false);
  const [showParticipantsModal, setShowParticipantsModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareMenuAnchor, setShareMenuAnchor] = useState<HTMLElement | null>(
    null
  );
  const [qrColor, setQrColor] = useState<string>('#000000');
  const [qrBgColor, setQrBgColor] = useState<string>('#ffffff');

  // RSVP表单状态
  const [rsvpForm, setRsvpForm] = useState({
    name: '',
    answers: {} as Record<string, any>, // 问卷问题答案（新格式）
  });

  // 问卷状态
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [surveyLoading, setSurveyLoading] = useState(false);

  // 提交状态
  const [submitStatus, setSubmitStatus] = useState<
    'initial' | 'loading' | 'success' | 'error'
  >('initial');

  const handleCreatePoster = () => {
    if (!meetup) return;

    const posterTitle =
      meetup.is_recurring && episode
        ? `${meetup.title}EP${episode.episode_number}${episode.theme ? `：${episode.theme}` : ''}`
        : meetup.title;
    const targetUrl = `${location.pathname}${location.search}`;
    const posterParams = new URLSearchParams({
      title: posterTitle,
      description: episode?.description || meetup.description,
      label: '活动详情',
      url: targetUrl,
    });

    navigate(`/page-poster?${posterParams.toString()}`);
  };

  // 加载活动详情
  useEffect(() => {
    const meetupId = getMeetupId();

    if (!meetupId) {
      setError('缺少活动ID参数');
      setIsLoading(false);
      return;
    }

    loadMeetupDetail(meetupId);
  }, [location.search]); // 依赖location.search而不是id

  useEffect(() => {
    if (!meetup || isLoading) return;
    const updateSection = () => {
      let current = 0;
      for (const { id: i } of sectionItems.slice(1)) {
        const section = document.getElementById(`meetup-section-${i}`);
        if (
          section &&
          section.getBoundingClientRect().top <= window.innerHeight * 0.4
        )
          current = i;
      }
      // 最后一节较短，滚到底时可能仍达不到视口 40% 的位置。
      if (
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >=
          document.documentElement.scrollHeight - 1
      ) {
        current = sectionItems[sectionItems.length - 1].id;
      }
      setActiveSection(current);
    };
    updateSection();
    window.addEventListener('scroll', updateSection, { passive: true });
    return () => window.removeEventListener('scroll', updateSection);
  }, [meetup, isLoading, episode, speakerSignups.length]);

  // 加载活动详情数据
  const loadMeetupDetail = async (meetupId: string) => {
    setIsLoading(true);
    setError(null);
    setEpisode(null);
    setSpeakerSignups([]);

    try {
      // 使用统一的api客户端获取活动详情
      const response = await meetupsApi.getById(meetupId);

      if (!response.success) {
        showSnackbar.error(`获取活动详情失败: ${response.error || '未知错误'}`);
        return;
      }

      const list = response.data?.meetups || [];

      console.log('获取活动详情原始响应:', response);

      if (list.length === 0) {
        showSnackbar.error('活动不存在');
        return;
      }

      const meetupData = list[0];

      // 处理数据格式，确保符合Meetup接口要求
      const processedMeetup: Meetup = {
        ...meetupData,
        status: (meetupData.status || MeetupStatus.UPCOMING) as MeetupStatus,
        created_at: meetupData.created_at || new Date().toISOString(),
        participant_count: meetupData.participant_count || 0,
        cover: meetupData.cover,
      };

      setMeetup(processedMeetup);

      // 如果是定期活动，加载对应期次信息
      let episodeId: number | undefined;
      if (hasMeetupEpisodes(processedMeetup)) {
        const searchParams = new URLSearchParams(location.search);
        const requestedDate = searchParams.get('date');
        const urlDate =
          getCurrentRoundtableDate(processedMeetup, requestedDate) ??
          requestedDate;
        // URL 传来的日期（从日历点击）→ 用北京时区解析；否则算最近一期
        const targetDay = urlDate
          ? dayjs(urlDate)
          : getNextOccurrence(processedMeetup.datetime);
        // 用 UTC 计算下一期日期，避免本地时区导致日期偏移
        const dateStr =
          urlDate ?? nextUTCOccurrenceDateStr(processedMeetup.datetime);
        const epNum = getEpisodeNumber(
          processedMeetup.episode_start_date!,
          targetDay
        );
        const epRes = await episodesApi.getByMeetupDate(
          Number(meetupId),
          dateStr
        );
        if (epRes.success) {
          const ep = epRes.data?.episode ?? {
            meetup_id: Number(meetupId),
            episode_number: epNum,
            date: dateStr,
          };
          setEpisode(ep);
          episodeId = ep.id;
          // 加载本期分享报名
          const spRes = await speakerSignupsApi.getByEpisode(
            Number(meetupId),
            epNum
          );
          if (spRes.success) setSpeakerSignups(spRes.data?.signups || []);
        }
      }

      // 加载参与者信息（定期活动传 episode_id，按期次过滤）
      loadParticipants(meetupId, episodeId, hasMeetupEpisodes(processedMeetup));

      // 如果活动关联了问卷，加载问卷信息
      if (processedMeetup.survey_id) {
        loadSurvey(processedMeetup.survey_id);
      }
    } catch (err) {
      setError('加载活动详情失败，请稍后重试');
    } finally {
      setIsLoading(false);
    }
  };

  // 加载问卷信息
  const loadSurvey = async (surveyId: string) => {
    setSurveyLoading(true);
    try {
      const response = await surveyApi.getById(surveyId);
      if (response.success && response.data) {
        setSurvey(response.data);
      }
    } catch (error) {
      console.error('加载问卷失败:', error);
      showSnackbar.error('加载报名问题失败');
    } finally {
      setSurveyLoading(false);
    }
  };

  // 渲染主内容
  const renderContent = () => {
    if (isLoading) {
      return <Loading message="加载活动详情中..." size={40} />;
    }

    if (error) {
      return (
        <ErrorCard
          message={error}
          description="请稍后重试或返回活动列表"
          onRetry={() => loadMeetupDetail(getMeetupId()!)}
          retryText="重新加载"
        />
      );
    }

    if (!meetup) {
      return (
        <Empty message="活动不存在" description="该活动可能已被删除或移动" />
      );
    }

    return renderMeetupDetail();
  };

  // 加载参与者信息
  const loadParticipants = async (
    meetupId: string,
    episodeId?: number,
    requiresEpisode?: boolean
  ) => {
    // 只有已配置分期的活动需要期次 ID；未配置分期的循环活动使用总报名名单。
    if (requiresEpisode && episodeId === undefined) {
      setParticipants([]);
      return;
    }
    try {
      const response = await rsvpApi.getByMeetupId(meetupId, episodeId);
      console.log('获取参与者列表原始响应:', response);
      if (!response.success) {
        showSnackbar.error(
          `获取参与者列表失败: ${response.error || '未知错误'}`
        );
        return;
      }

      const rsvps = response?.data?.rsvps || [];
      const processedParticipants: Participant[] = rsvps.filter(
        (item) => `${item.meetup_id}` === meetupId
      );

      setParticipants(processedParticipants);

      const userInfo = getUserInfo();
      const userWechat = userInfo?.wechat_id?.trim();
      const userId = userInfo?.id;
      if (userWechat || userId) {
        const isRSVPed = processedParticipants.some((p: any) => {
          const matchWechat = userWechat && p.wechat_id === userWechat;
          const matchUserId =
            userId && p.user_id && String(p.user_id) === String(userId);
          return matchWechat || matchUserId;
        });
        setIsCurrentUserRSVPed(isRSVPed);
      }
    } catch (err) {
      console.error('加载参与者信息失败:', err);
      showSnackbar.error('加载参与者信息失败，请稍后重试');
    }
  };

  // 报名参加活动
  const handleJoinMeetup = async () => {
    if (!meetup) return;

    setIsActionLoading(true);
    try {
      const userInfo = getUserInfo();
      const loggedIn = isUserLoggedIn();

      // 如果活动设置了需要登录且用户未登录，则跳转到登录页
      if (!loggedIn && !meetup?.skip_login) {
        showSnackbar.warning('请先登录后再报名参加活动');
        const redirect = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        navigate(`/login?redirect=${encodeURIComponent(redirect)}`);
        return;
      }

      // 初始化问卷答案
      const initialAnswers: Record<string, any> = {};
      if (survey) {
        survey.questions.forEach((q) => {
          initialAnswers[q.id] = '';
        });
      }

      // 填充用户信息（登录用户自动填充，未登录用户留空让用户填写）
      setRsvpForm({
        name: loggedIn ? userInfo?.name || userInfo?.email || '' : '',
        answers: initialAnswers,
      });
      setShowRSVPDialog(true);
    } catch (error) {
      console.error('处理报名失败:', error);
      showSnackbar.error('处理报名请求失败，请稍后重试');
    } finally {
      setIsActionLoading(false);
    }
  };

  // 提交RSVP
  const handleSubmitRSVP = async () => {
    if (!meetup) return;

    if (!rsvpForm.name.trim()) {
      showSnackbar.warning('请输入您的姓名');
      return;
    }

    // 检查问卷必填问题
    if (survey) {
      const missingRequired = survey.questions.filter((q) => {
        const answer = rsvpForm.answers[q.id];
        return q.required && !hasQuestionValue(q.type, answer);
      });
      if (missingRequired.length > 0) {
        showSnackbar.warning('请回答所有必填问题');
        return;
      }
    }

    setSubmitStatus('loading');

    try {
      const loggedIn = isUserLoggedIn();

      // 准备报名数据（支持未登录用户报名）
      const rsvpPayload: Record<string, any> = {
        meetup_id: Number(meetup.id),
        name: rsvpForm.name.trim(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };

      // 登录用户才传 user_id
      if (loggedIn) {
        rsvpPayload.user_id = getUserId();
      }

      if (episode) {
        rsvpPayload.episode_date = episode.date;
        rsvpPayload.episode_number = episode.episode_number;
      }

      let surveySubmissionId: string | null = null;

      // 如果有问卷，先提交问卷答案
      if (survey && meetup.survey_id) {
        // 将 Record<string, any> 转换为 QuestionAnswer[] 格式
        const answers = Object.entries(rsvpForm.answers).map(
          ([questionId, value]) => ({
            questionId,
            value,
          })
        );
        const surveyResponse = await surveyApi.submit({
          survey_id: meetup.survey_id,
          respondent_id: loggedIn ? getUserId() || '' : '',
          answers,
        });

        if (!surveyResponse.success) {
          throw new Error(surveyResponse.error || '提交问卷失败');
        }

        surveySubmissionId = surveyResponse.data?.id || null;
      }

      // 添加问卷提交ID到报名数据
      if (surveySubmissionId) {
        rsvpPayload.survey_submission_id = surveySubmissionId;
      }

      // 提交报名
      const rsvpResponse = await rsvpApi.create(rsvpPayload);

      if (!rsvpResponse.success) {
        const msg = (rsvpResponse as any)?.error || '报名失败';
        if (/已经报名/.test(msg)) {
          setSubmitStatus('success');
          setTimeout(() => {
            setShowRSVPDialog(false);
            setTimeout(() => setShowFollowModal(true), 300);
            setSubmitStatus('initial');
          }, 500);
          return;
        }
        throw new Error(msg);
      }

      // 从返回的RSVP里拿 episode_id（新建 episode 时 backend 会返回）
      const returnedRsvp = rsvpResponse.data?.rsvp;
      const returnedEpisodeId: number | undefined =
        returnedRsvp?.episode_id ?? episode?.id;

      setSubmitStatus('success');

      setTimeout(() => {
        setShowRSVPDialog(false);
        // 刷新报名名单（用确认的 episode_id，确保新建期次也能正确过滤）
        loadParticipants(
          String(meetup.id),
          returnedEpisodeId,
          hasMeetupEpisodes(meetup)
        );
        setTimeout(() => setShowFollowModal(true), 300);
        setSubmitStatus('initial');
      }, 800);
    } catch (error) {
      console.error('报名失败:', error);
      const serverMsg =
        (error && (error as any).error) ||
        (error && (error as any).message) ||
        '报名失败，请稍后重试';
      if (/已经报名/.test(serverMsg)) {
        setSubmitStatus('success');
        setTimeout(() => {
          setShowRSVPDialog(false);
          setShowFollowModal(true);
          setSubmitStatus('initial');
        }, 500);
        return;
      }
      setSubmitStatus('error');
      showSnackbar.error(serverMsg);
      setTimeout(() => {
        setSubmitStatus('initial');
      }, 2000);
    }
  };

  const handleOpenSpeakerForm = () => {
    const user = getUserInfo();
    setSpeakerForm((current) => ({
      ...current,
      name: user?.name || user?.email || '',
      email: user?.email || '',
    }));
    setShowSpeakerForm(true);
  };

  // 提交分享报名
  const handleSpeakerSubmit = async () => {
    if (!episode || !speakerForm.name.trim() || !speakerForm.topic.trim())
      return;
    setSpeakerSubmitting(true);
    try {
      const res = await speakerSignupsApi.create({
        meetup_id: episode.meetup_id,
        episode_number: episode.episode_number,
        episode_date: episode.date,
        name: speakerForm.name,
        email: speakerForm.email.trim() || undefined,
        topic: speakerForm.topic,
        duration: speakerForm.duration || undefined,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (res.success && res.data?.signup) {
        const newSignup = res.data.signup;
        setSpeakerSignups((prev) => [...prev, newSignup]);
        setSpeakerForm({ name: '', email: '', topic: '', duration: '' });
        setShowSpeakerForm(false);
        if (Number(episode.meetup_id) === 39) {
          setShowSpeakerGroup(true);
        } else {
          showSnackbar.success('分享申请已提交！');
        }
      } else {
        showSnackbar.error('报名失败，请稍后重试');
      }
    } catch {
      showSnackbar.error('报名失败，请稍后重试');
    } finally {
      setSpeakerSubmitting(false);
    }
  };

  // Organizer 更新报名状态
  const handleUpdateSignupStatus = async (
    id: number,
    status: 'confirmed' | 'cancelled'
  ) => {
    const res = await speakerSignupsApi.updateStatus(id, status);
    if (res.success) {
      setSpeakerSignups((prev) =>
        status === 'cancelled'
          ? prev.filter((s) => s.id !== id)
          : prev.map((s) => (s.id === id ? { ...s, status } : s))
      );
    }
  };

  // 保存期次主题
  const handleSaveEpisodeTheme = async () => {
    if (!episode) return;
    setEpisodeSaving(true);
    try {
      const res = await episodesApi.upsert({
        meetup_id: episode.meetup_id,
        episode_number: episode.episode_number,
        date: episode.date,
        theme: episodeThemeInput.trim() || undefined,
        description: episodeDescInput.trim() || undefined,
      });
      if (res.success && res.data?.episode) {
        setEpisode(res.data.episode);
        showSnackbar.success('主题已保存');
      } else {
        showSnackbar.error('保存失败');
      }
    } catch {
      showSnackbar.error('保存失败');
    } finally {
      setEpisodeSaving(false);
      setShowEpisodeEditor(false);
    }
  };

  // 查看参与者列表
  const handleViewParticipants = () => {
    setShowParticipantsModal(true);
  };

  // 渲染活动详情
  const renderMeetupDetail = () => {
    if (!meetup) return null;

    const roundtableDate = getCurrentRoundtableDate(
      meetup,
      new URLSearchParams(location.search).get('date')
    );

    // 循环活动：用 episode.date（本地日期）+ meetup 本地时分，避免 UTC 偏移导致日期偏移一天
    // 普通活动：直接用 meetup.datetime
    const displayDatetime = (() => {
      if (roundtableDate) return getNextOccurrence(meetup.datetime);
      if (meetup.is_recurring && episode?.date) {
        const [y, m, d] = episode.date.split('-').map(Number);
        const baseLocal = dayjs(meetup.datetime);
        return dayjs(
          new Date(y, m - 1, d, baseLocal.hour(), baseLocal.minute())
        );
      }
      return dayjs(meetup.datetime);
    })();
    const isUpcomingMeetup = displayDatetime.isAfter(dayjs());
    const formattedDate = displayDatetime.format('YYYY-MM-DD');
    const formattedTime = displayDatetime.format('HH:mm');
    const weekdayNames = [
      '周日',
      '周一',
      '周二',
      '周三',
      '周四',
      '周五',
      '周六',
    ];
    const weekday = weekdayNames[displayDatetime.day()];
    const limitRaw = Number((meetup.max_ppl ?? -1) as any);
    const isUnlimited =
      !Number.isFinite(limitRaw) || limitRaw <= 0 || limitRaw === -1;

    return (
      <Box sx={{ mt: 4, display: 'flow-root' }}>
        <Box
          sx={{ maxWidth: '600px', margin: '0 auto', marginBottom: '1.5rem' }}
        >
          <Box sx={{ padding: { xs: '1rem', md: '1.5rem' } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2, gap: 2 }}>
              <Chip
                label={MeetupLabelMap[meetup.mode]}
                color={meetup.mode === 'online' ? 'primary' : 'secondary'}
                size="small"
              />
              <Chip
                label={isUpcomingMeetup ? '可报名' : '已结束'}
                color={isUpcomingMeetup ? 'success' : 'default'}
                size="small"
              />
            </Box>

            <Box
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1,
                mb: 3,
                flexWrap: 'wrap',
              }}
            >
              <Typography
                variant="h1"
                component="h1"
                sx={{
                  fontWeight: 'bold',
                  color: '#625c55',
                  fontSize: { xs: '1.5rem', sm: '1.8rem', md: '2rem' },
                  flex: 1,
                }}
              >
                {meetup.is_recurring && episode
                  ? `${meetup.title}EP${episode.episode_number}${episode.theme ? `：${episode.theme}` : ''}`
                  : meetup.title}
              </Typography>
              {meetup.is_recurring && isOrganizer() && (
                <Tooltip title="编辑本期内容">
                  <IconButton
                    size="small"
                    sx={{ mt: 0.5, flexShrink: 0 }}
                    onClick={() => {
                      setEpisodeThemeInput(episode?.theme || '');
                      setEpisodeDescInput(episode?.description || '');
                      setShowEpisodeEditor(true);
                    }}
                  >
                    <EditIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </Box>

            <Box
              component="section"
              aria-label="活动基本信息"
              sx={{ mb: 2.5, color: '#625c55', fontSize: 16, lineHeight: 1.6 }}
            >
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  columnGap: 1,
                  rowGap: 0.25,
                  alignItems: 'baseline',
                }}
              >
                <Box component="span" sx={{ color: '#333', fontWeight: 500 }}>
                  {formattedDate} {weekday}
                </Box>
                <Box
                  component="span"
                  sx={{ color: '#c6532b', fontWeight: 500 }}
                >
                  {formattedTime}
                </Box>
                {meetup.duration && (
                  <Box component="span" sx={{ fontSize: 14 }}>
                    · {meetup.duration} 小时
                  </Box>
                )}
              </Box>
              {meetup.location && (
                <Box
                  sx={{
                    mt: 0.75,
                    display: 'flex',
                    gap: 1,
                    alignItems: 'baseline',
                  }}
                >
                  <Box
                    component="span"
                    sx={{ flexShrink: 0, color: '#80766e', fontSize: 14 }}
                  >
                    地点
                  </Box>
                  <Box
                    component="span"
                    sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
                  >
                    {meetup.location}
                  </Box>
                </Box>
              )}
              <Box sx={{ mt: 0.5, color: '#80766e', fontSize: 14 }}>
                {isUnlimited ? '人数不限' : `最多 ${limitRaw} 人`}
              </Box>
            </Box>

            {/* 活动介绍 */}
            <Card
              id="meetup-section-1"
              sx={{
                scrollMarginTop: 80,
                mb: 4,
                borderRadius: 0,
                boxShadow: 'none',
                bgcolor: 'transparent',
                borderTop: '1px solid #e8dfd3',
                padding: { xs: '20px 0', md: '24px 16px' },
              }}
            >
              <Typography variant="h6" sx={{ mb: 2, color: '#625c55' }}>
                活动介绍
              </Typography>
              <Box
                id="meetup-description"
                sx={{
                  position: 'relative',
                  overflow: 'hidden',
                  fontSize: { xs: 16, sm: 16 },
                  lineHeight: 1.85,
                  color: '#625c55',
                  overflowWrap: 'anywhere',
                }}
              >
                {(meetup.is_recurring && episode?.description
                  ? episode.description
                  : meetup.description
                )
                  .split(/\n\s*\n/)
                  .filter(Boolean)
                  .map((paragraph, index) => (
                    <Box
                      key={index}
                      sx={{
                        mb: 2.5,
                        ...(index === 0 && {
                          pl: 2,
                          py: 0.5,
                          borderLeft: '3px solid #ff7f50',
                          mb: 3,
                        }),
                      }}
                    >
                      {paragraph
                        .trim()
                        .split('\n')
                        .map((line, lineIndex) => {
                          const text = line.trim();
                          const labeled = text.match(
                            /^([^：:]{2,8})[：:](.+)$/
                          );
                          const heading =
                            !labeled &&
                            text.length <= 16 &&
                            !/[，。；！？,.!?]/.test(text);
                          return (
                            <Typography
                              key={lineIndex}
                              component="p"
                              sx={{
                                m: 0,
                                mb: labeled ? 1.5 : 0.5,
                                lineHeight: 1.85,
                                fontSize: index === 0 ? 18 : 16,
                                fontWeight: index === 0 || heading ? 600 : 400,
                                color:
                                  index === 0 || heading ? '#333' : '#625c55',
                                ...(heading && { mt: 1, mb: 1.5 }),
                              }}
                            >
                              {labeled ? (
                                <>
                                  <Box
                                    component="strong"
                                    sx={{ color: '#333', fontWeight: 600 }}
                                  >
                                    {labeled[1]}
                                    {text.includes('：') ? '：' : ':'}
                                  </Box>
                                  {labeled[2]}
                                </>
                              ) : (
                                text
                              )}
                            </Typography>
                          );
                        })}
                    </Box>
                  ))}
              </Box>
              {roundtableDate && (
                <Box
                  role="group"
                  aria-label="参与本期活动"
                  sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 1,
                    mt: 2,
                  }}
                >
                  <Button
                    variant="contained"
                    size="medium"
                    onClick={handleJoinMeetup}
                    disabled={isActionLoading || isCurrentUserRSVPed}
                    sx={{
                      textTransform: 'none',
                      display: { xs: 'none', md: 'inline-flex' },
                    }}
                  >
                    {isCurrentUserRSVPed ? '已报名' : '报名参加'}
                  </Button>
                  <Button
                    variant="text"
                    size="medium"
                    onClick={handleOpenSpeakerForm}
                    disabled={!episode}
                    sx={{ textTransform: 'none' }}
                  >
                    申请分享
                  </Button>
                  <Button
                    variant="text"
                    size="medium"
                    component={Link}
                    to={`/questions?date=${roundtableDate}#submit-question`}
                    sx={{ textTransform: 'none' }}
                  >
                    提交问题场景
                  </Button>
                </Box>
              )}
            </Card>

            {(meetup.cover || meetup.qrcode) && (
              <Box
                component="section"
                aria-label="活动联系二维码"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  py: 2.5,
                  mb: 2,
                  borderTop: '1px solid #eddfd4',
                }}
              >
                <Button
                  onClick={() => setShowQRModal(true)}
                  aria-label="放大活动二维码"
                  sx={{
                    p: 0.5,
                    flexShrink: 0,
                    bgcolor: '#fff',
                    border: '1px solid #eddfd4',
                    borderRadius: 2,
                  }}
                >
                  <Box
                    component="img"
                    src={meetup.cover || meetup.qrcode}
                    alt="活动联系二维码"
                    sx={{
                      width: 112,
                      height: 112,
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                </Button>
                <Box>
                  <Typography sx={{ fontSize: 16, fontWeight: 600 }}>
                    扫码联系 · 参与活动
                  </Typography>
                  <Typography sx={{ mt: 0.5, fontSize: 14, color: '#80766e' }}>
                    点击放大，扫码或长按识别
                  </Typography>
                </Box>
              </Box>
            )}

            {!!meetup.feedback_images?.length && (
              <Box
                id={
                  meetup.feedback_images?.length
                    ? 'meetup-section-3'
                    : undefined
                }
                sx={{ scrollMarginTop: 80 }}
              >
                <MeetupFeedback
                  showManagement={false}
                  key={meetup.id}
                  meetup={meetup}
                  onSaved={setMeetup}
                />
              </Box>
            )}

            {/* 分享报名（循环活动专属） */}
            {meetup.is_recurring && episode && (
              <Card
                id="meetup-section-4"
                sx={{
                  scrollMarginTop: 80,
                  mb: 4,
                  padding: '1rem',
                  borderRadius: '8px',
                }}
              >
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    mb: 2,
                  }}
                >
                  <Typography variant="h6" sx={{ color: '#625c55' }}>
                    本期分享者{' '}
                    {speakerSignups.length > 0 && `(${speakerSignups.length})`}
                  </Typography>
                  {!roundtableDate && (
                    <Button
                      variant="contained"
                      size="small"
                      onClick={handleOpenSpeakerForm}
                      sx={{ fontWeight: 600 }}
                    >
                      申请分享 🎤
                    </Button>
                  )}
                </Box>

                {speakerSignups.length === 0 ? (
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ textAlign: 'center', py: 2 }}
                  >
                    {roundtableDate
                      ? '还没有人报名分享，欢迎在上方申请！'
                      : '还没有人报名分享，来做第一个吧！'}
                  </Typography>
                ) : (
                  <Box
                    sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
                  >
                    {speakerSignups.map((s, i) => (
                      <Box
                        key={s.id}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          p: 1.5,
                          bgcolor:
                            s.status === 'confirmed'
                              ? '#f0fdf4'
                              : s.status === 'pending'
                                ? '#fffbeb'
                                : '#f9f9f9',
                          borderRadius: 1,
                          border: '1px solid',
                          borderColor:
                            s.status === 'confirmed'
                              ? '#bbf7d0'
                              : s.status === 'pending'
                                ? '#fde68a'
                                : '#eee',
                        }}
                      >
                        <Box>
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1,
                            }}
                          >
                            <Typography variant="body2" fontWeight={600}>
                              {i + 1}. {s.name}
                            </Typography>
                            {s.status === 'confirmed' && (
                              <Chip
                                label="已确认"
                                size="small"
                                color="success"
                                sx={{ height: 18, fontSize: '0.65rem' }}
                              />
                            )}
                            {s.status === 'pending' && (
                              <Chip
                                label="待处理"
                                size="small"
                                color="warning"
                                sx={{ height: 18, fontSize: '0.65rem' }}
                              />
                            )}
                          </Box>
                          <Typography variant="body2" color="text.secondary">
                            {s.topic}
                            {s.duration ? ` · ${s.duration}` : ''}
                          </Typography>
                        </Box>
                        {isOrganizer() && (
                          <Box sx={{ display: 'flex', gap: 0.5 }}>
                            {s.status === 'pending' && (
                              <Button
                                size="small"
                                color="success"
                                onClick={() =>
                                  handleUpdateSignupStatus(s.id!, 'confirmed')
                                }
                              >
                                通过
                              </Button>
                            )}
                            <Button
                              size="small"
                              color="error"
                              onClick={() =>
                                handleUpdateSignupStatus(s.id!, 'cancelled')
                              }
                              disabled={s.status === 'cancelled'}
                            >
                              移除
                            </Button>
                          </Box>
                        )}
                      </Box>
                    ))}
                  </Box>
                )}

                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', mt: 1.5 }}
                >
                  如需取消或修改，请在微信群里知会下就行
                </Typography>
              </Card>
            )}

            {/* 组织者信息 */}
            <Box
              id="meetup-section-2"
              sx={{
                scrollMarginTop: 96,
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                py: 2.5,
                borderTop: meetup.feedback_images?.length
                  ? 'none'
                  : '1px solid #e8dfd3',
                borderBottom: '1px solid #e8dfd3',
                mb: 3,
              }}
            >
              <Avatar
                sx={{ width: 32, height: 32, bgcolor: '#ff7f50', fontSize: 15 }}
              >
                {meetup.creator.charAt(0)}
              </Avatar>
              <Box>
                <Typography
                  sx={{ fontSize: 10, letterSpacing: 2, color: '#9a9187' }}
                >
                  活动发起人
                </Typography>
                <Typography sx={{ fontSize: 14, color: '#333333' }}>
                  {meetup.creator}
                </Typography>
              </Box>
            </Box>

            {/* 操作按钮 */}
            <Box
              sx={{
                mt: 2,
                textAlign: 'center',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 1,
                '& .MuiButton-root, & .MuiIconButton-root': {
                  boxShadow: 'none',
                  backgroundImage: 'none',
                  fontSize: 12,
                },
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  mb: 0,
                }}
              >
                <Button
                  variant="text"
                  onClick={handleViewParticipants}
                  sx={{ textTransform: 'none' }}
                >
                  {participants.length}
                  {isUnlimited ? '' : `/${limitRaw}`} 人已报名
                </Button>
                {/* 编辑按钮 - 只有活动创建者可以看到 */}
                {isUserLoggedIn() && isMeetupOwner(meetup) && (
                  <>
                    <Tooltip title="编辑活动">
                      <IconButton
                        component={Link}
                        to={`/edit-meetup?id=${meetup.id}`}
                        sx={{ ml: 1, color: 'primary.main' }}
                      >
                        <EditIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="管理参与者">
                      <IconButton
                        component={Link}
                        to={`/meetup-participants?id=${meetup.id}`}
                        sx={{ ml: 1, color: 'primary.main' }}
                      >
                        <span style={{ fontSize: 12 }}>名单</span>
                      </IconButton>
                    </Tooltip>
                    <MeetupFeedback
                      key={`management-${meetup.id}`}
                      meetup={meetup}
                      onSaved={setMeetup}
                      managementOnly
                    />
                  </>
                )}
              </Box>

              <Box
                sx={{
                  display: 'flex',
                  gap: 2,
                  justifyContent: 'center',
                  mb: 2,
                  flexWrap: 'wrap',
                }}
              >
                <Button
                  id="meetup-share-tools-button"
                  aria-haspopup="menu"
                  aria-controls={
                    shareMenuAnchor ? 'meetup-share-tools-menu' : undefined
                  }
                  aria-expanded={shareMenuAnchor ? 'true' : undefined}
                  variant="text"
                  size="medium"
                  color="inherit"
                  onClick={(event) => setShareMenuAnchor(event.currentTarget)}
                  sx={{ textTransform: 'none', color: 'text.secondary' }}
                >
                  转发活动
                </Button>
                {isUpcomingMeetup &&
                  !isCurrentUserRSVPed &&
                  !roundtableDate && (
                    <Button
                      variant="contained"
                      onClick={handleJoinMeetup}
                      disabled={isActionLoading}
                      startIcon={
                        isActionLoading ? (
                          <CircularProgress size={16} />
                        ) : undefined
                      }
                      sx={{
                        display: { xs: 'none', md: 'inline-flex' },
                        py: 1.2,
                        px: 4,
                        fontSize: '1rem',
                        textTransform: 'none',
                      }}
                    >
                      我要参加
                    </Button>
                  )}
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>
    );
  };

  return (
    <Box
      className="meetup-invitation"
      sx={{
        minHeight: '100vh',
        bgcolor: '#fffaf3',
        '& .MuiButton-root': { boxShadow: 'none', backgroundImage: 'none' },
        '& .MuiCard-root': {
          boxShadow: 'none',
          bgcolor: 'transparent',
          borderRadius: 0,
        },
        '& h6': { fontSize: '1rem', fontWeight: 500, letterSpacing: 1 },
      }}
    >
      <Container
        maxWidth="lg"
        sx={{
          py: 1,
          pb: 12,
          pl: { xs: '56px', md: 3 },
          pr: { xs: 2, md: 3 },
          maxWidth: '720px !important',
          width: { xs: '100%', md: 'calc(100% - 256px)' },
        }}
      >
        <Box sx={{ mb: 1 }}>
          <Button
            component={Link}
            to="/meetups"
            variant="text"
            startIcon={<span>←</span>}
            sx={{ textTransform: 'none', color: '#625c55' }}
          >
            返回活动列表
          </Button>
        </Box>

        {meetup && (
          <Box
            component="nav"
            aria-label="活动章节"
            sx={{
              display: 'flex',
              flexDirection: 'column',
              gap: 0.5,
              position: 'fixed',
              left: { xs: 0, md: 'max(16px, calc(50% - 480px))' },
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 1100,
              p: '6px 0',
              borderRadius: 8,
              bgcolor: 'rgba(255,249,240,.88)',
              backdropFilter: 'blur(12px)',
              border: 'none',
            }}
          >
            {sectionItems.map(({ label, id: index, title }) => (
              <Button
                key={label}
                aria-label={title}
                aria-current={activeSection === index ? 'location' : undefined}
                onClick={() => {
                  setActiveSection(index);
                  document
                    .getElementById(`meetup-section-${index}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                sx={{
                  minWidth: 40,
                  minHeight: 44,
                  p: '6px 2px',
                  flexDirection: 'column',
                  gap: '5px',
                  fontSize: 9,
                  lineHeight: 1.2,
                  letterSpacing: 1,
                  color: activeSection === index ? '#c6532b' : '#9a9187',
                  borderRadius: 6,
                  '&:hover': { bgcolor: 'rgba(167,130,90,.08)' },
                }}
              >
                <Box
                  component="span"
                  sx={{
                    width: activeSection === index ? 6 : 4,
                    height: activeSection === index ? 6 : 4,
                    borderRadius: '50%',
                    bgcolor: 'currentColor',
                    transition: 'all .2s',
                  }}
                />
                {label}
              </Button>
            ))}
          </Box>
        )}
        <Box id="meetup-section-0" sx={{ scrollMarginTop: 80 }}>
          {renderContent()}
        </Box>
      </Container>

      {meetup &&
        !isLoading &&
        (meetup.is_recurring || dayjs(meetup.datetime).isAfter(dayjs())) && (
          <Box
            sx={{
              display: { xs: 'flex', md: 'none' },
              position: 'fixed',
              bottom: 0,
              left: 0,
              right: 0,
              zIndex: 1150,
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 2,
              px: 3,
              pt: 1.5,
              pb: 'max(12px, env(safe-area-inset-bottom))',
              bgcolor: 'rgba(255,252,248,.96)',
              backdropFilter: 'blur(16px)',
              borderTop: '1px solid #e8dfd3',
            }}
          >
            {meetup.is_recurring && episode ? (
              <Button
                variant="outlined"
                onClick={handleOpenSpeakerForm}
                sx={{
                  flex: 1,
                  minHeight: 46,
                  fontSize: 16,
                  fontWeight: 600,
                  borderRadius: 8,
                  borderColor: 'primary.main',
                  whiteSpace: 'nowrap',
                }}
              >
                申请分享
              </Button>
            ) : (
              <Button
                onClick={() => setShowShareModal(true)}
                sx={{ fontSize: 15, minHeight: 46 }}
              >
                分享邀请
              </Button>
            )}
            <Button
              variant="contained"
              disabled={isActionLoading || isCurrentUserRSVPed}
              onClick={handleJoinMeetup}
              sx={{
                flex: 1,
                minHeight: 46,
                fontSize: 16,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                borderRadius: 8,
                px: 2,
                bgcolor: 'primary.main',
                '&:hover': { bgcolor: '#e76b3e' },
              }}
            >
              {isCurrentUserRSVPed ? '已报名' : '报名参加'}
            </Button>
          </Box>
        )}

      {/* 报名确认对话框 */}
      <Dialog
        open={showRSVPDialog}
        onClose={() => setShowRSVPDialog(false)}
        maxWidth="xs"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle sx={{ pb: 0 }}>
          {isUserLoggedIn() ? `确认报名` : '填写报名信息'}
        </DialogTitle>
        <DialogContent>
          {isUserLoggedIn() ? (
            <Box sx={{ pt: 1.5 }}>
              <Typography variant="body2" color="text.secondary">
                以 <strong>{rsvpForm.name || '您'}</strong>{' '}
                的身份报名参加本次活动。
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ mt: 1, display: 'block' }}
              >
                报名成功后将自动下载日历文件，可添加到您的日历应用。
              </Typography>
              {/* 问卷问题 */}
              {survey && (
                <Box sx={{ mt: 2 }}>
                  {surveyLoading ? (
                    <Box
                      sx={{ display: 'flex', justifyContent: 'center', py: 2 }}
                    >
                      <CircularProgress size={24} />
                    </Box>
                  ) : (
                    survey.questions.map((question: any, index: number) => (
                      <QuestionRenderer
                        key={question.id}
                        question={question}
                        value={
                          rsvpForm.answers[question.id] ||
                          (question.type === 'rating'
                            ? 0
                            : question.type === 'multiple'
                              ? []
                              : '')
                        }
                        onChange={(value) =>
                          setRsvpForm((prev) => ({
                            ...prev,
                            answers: {
                              ...prev.answers,
                              [question.id]: value,
                            },
                          }))
                        }
                        index={index}
                        error={
                          question.required &&
                          !hasQuestionValue(
                            question.type,
                            rsvpForm.answers[question.id]
                          )
                        }
                        helperText={
                          question.required &&
                          !hasQuestionValue(
                            question.type,
                            rsvpForm.answers[question.id]
                          )
                            ? '请回答此问题'
                            : undefined
                        }
                        readOnly={
                          submitStatus === 'loading' ||
                          submitStatus === 'success'
                        }
                      />
                    ))
                  )}
                </Box>
              )}
            </Box>
          ) : (
            <Box sx={{ mt: 1 }}>
              <TextField
                fullWidth
                label="姓名"
                value={rsvpForm.name}
                onChange={(e) =>
                  setRsvpForm((prev) => ({ ...prev, name: e.target.value }))
                }
                margin="normal"
                disabled={
                  submitStatus === 'loading' || submitStatus === 'success'
                }
              />
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ mt: 0.5, display: 'block' }}
              >
                报名成功后将自动下载日历文件。
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setShowRSVPDialog(false)}
            disabled={submitStatus === 'loading' || submitStatus === 'success'}
          >
            取消
          </Button>
          <Button
            variant="contained"
            onClick={handleSubmitRSVP}
            disabled={submitStatus === 'loading' || submitStatus === 'success'}
            startIcon={
              submitStatus === 'loading' ? (
                <CircularProgress size={16} />
              ) : undefined
            }
            color={submitStatus === 'success' ? 'success' : 'primary'}
            sx={{
              bgcolor: submitStatus !== 'success' ? '#ff6348' : undefined,
              '&:hover': {
                bgcolor: submitStatus !== 'success' ? '#ff4500' : undefined,
              },
            }}
          >
            {submitStatus === 'loading'
              ? '提交中...'
              : submitStatus === 'success'
                ? '报名成功！'
                : '确认报名'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* 关注公众号弹窗 */}
      <Dialog
        open={showFollowModal}
        onClose={() => setShowFollowModal(false)}
        maxWidth="xs"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle sx={{ textAlign: 'center', pb: 0 }}>
          🎉 报名成功！
        </DialogTitle>
        <DialogContent sx={{ textAlign: 'center', py: 3 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            扫码关注公众号，了解社群最新动态
            <br />
            并通过公众号联系我们加入微信群
          </Typography>
          <img
            src="/images/qrcode_for_gh_e0969fd9d88b_344.jpg"
            alt="启发星球笔记公众号"
            style={{ width: 180, height: 180, borderRadius: 8 }}
          />
          <Typography
            variant="caption"
            display="block"
            color="text.secondary"
            sx={{ mt: 1.5 }}
          >
            启发星球笔记
          </Typography>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'center', pb: 2 }}>
          <Button
            variant="contained"
            onClick={() => setShowFollowModal(false)}
            sx={{ bgcolor: '#ff6348', '&:hover': { bgcolor: '#ff4500' } }}
          >
            好的
          </Button>
        </DialogActions>
      </Dialog>

      {/* 二维码弹窗 */}
      <Dialog
        open={showQRModal && !!(meetup?.cover || meetup?.qrcode)}
        onClose={() => setShowQRModal(false)}
        maxWidth="sm"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle>活动联系二维码</DialogTitle>
        <DialogContent sx={{ textAlign: 'center', py: 4 }}>
          {(meetup?.cover || meetup?.qrcode) && (
            <img
              src={meetup.cover || meetup.qrcode}
              alt="群聊二维码"
              style={{
                maxWidth: '80%',
                height: 'auto',
                borderRadius: 8,
                marginBottom: '1.5rem',
                border: '1px solid rgba(0, 0, 0, 0.05)',
              }}
            />
          )}
          <Typography
            variant="body1"
            sx={{ color: 'var(--text-light)', mb: 2 }}
          >
            请使用微信扫码或长按识别，联系活动组织者
          </Typography>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'center' }}>
          <Button
            variant="contained"
            onClick={() => setShowQRModal(false)}
            sx={{ textTransform: 'none' }}
          >
            关闭
          </Button>
        </DialogActions>
      </Dialog>

      {/* 参与者列表弹窗 */}
      <Dialog
        open={showParticipantsModal}
        onClose={() => setShowParticipantsModal(false)}
        maxWidth="sm"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle>报名人员名单</DialogTitle>
        <DialogContent>
          <Box sx={{ maxHeight: 300, overflowY: 'auto', mt: 2 }}>
            {participants.length > 0 ? (
              participants.map((participant, index) => (
                <Box
                  key={index}
                  sx={{
                    padding: '0.75rem 0',
                    borderBottom: '1px solid #f0f0f0',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <Avatar sx={{ mr: 2, bgcolor: 'var(--text-lighter)' }}>
                    {participant.name.charAt(0)}
                  </Avatar>
                  <Typography>{participant.name}</Typography>
                </Box>
              ))
            ) : (
              <Box sx={{ textAlign: 'center', py: 4 }}>
                <Typography variant="body1" sx={{ color: '#999' }}>
                  暂无报名人员
                </Typography>
              </Box>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'center' }}>
          <Button
            variant="contained"
            onClick={() => setShowParticipantsModal(false)}
            sx={{ textTransform: 'none' }}
          >
            关闭
          </Button>
        </DialogActions>
      </Dialog>

      <Menu
        id="meetup-share-tools-menu"
        anchorEl={shareMenuAnchor}
        open={Boolean(shareMenuAnchor)}
        onClose={() => setShareMenuAnchor(null)}
        slotProps={{ list: { 'aria-labelledby': 'meetup-share-tools-button' } }}
      >
        <MenuItem
          onClick={() => {
            setShareMenuAnchor(null);
            setShowShareModal(true);
          }}
        >
          活动链接与二维码
        </MenuItem>
        <MenuItem
          onClick={() => {
            setShareMenuAnchor(null);
            handleCreatePoster();
          }}
        >
          生成活动海报
        </MenuItem>
      </Menu>

      {/* 分享活动对话框 */}
      <Dialog
        open={showShareModal}
        onClose={() => setShowShareModal(false)}
        maxWidth="sm"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>转发活动</span>
          <IconButton onClick={() => setShowShareModal(false)} size="small">
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {meetup && (
            <Box sx={{ textAlign: 'center' }}>
              <Typography variant="h6" gutterBottom>
                {meetup.title}
              </Typography>

              <Grid container spacing={2} sx={{ mb: 3 }}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="二维码颜色"
                    type="color"
                    value={qrColor}
                    onChange={(e) => setQrColor(e.target.value)}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="背景颜色"
                    type="color"
                    value={qrBgColor}
                    onChange={(e) => setQrBgColor(e.target.value)}
                  />
                </Grid>
              </Grid>

              <Box sx={{ mb: 4, display: 'flex', justifyContent: 'center' }}>
                <QRCode
                  value={`${window.location.origin}/meetup-detail?id=${meetup.id}`}
                  size={200}
                  level="H"
                  fgColor={qrColor}
                  bgColor={qrBgColor}
                />
              </Box>
              <TextField
                fullWidth
                value={`${window.location.origin}/meetup-detail?id=${meetup.id}`}
                slotProps={{
                  htmlInput: {
                    readOnly: true,
                  },
                }}
                sx={{ mb: 3 }}
              />
              <Button
                variant="contained"
                fullWidth
                onClick={() => {
                  const meetupUrl = `${window.location.origin}/meetup-detail?id=${meetup.id}`;
                  navigator.clipboard
                    .writeText(meetupUrl)
                    .then(() => {
                      showSnackbar.success('活动链接已复制到剪贴板');
                    })
                    .catch(() => {
                      showSnackbar.error('复制链接失败，请手动复制');
                    });
                }}
              >
                复制链接
              </Button>
            </Box>
          )}
        </DialogContent>
      </Dialog>

      <SpeakerGroupDialog
        open={showSpeakerGroup}
        onClose={() => setShowSpeakerGroup(false)}
      />

      {/* 分享报名弹窗 */}
      <Dialog
        open={showSpeakerForm}
        onClose={() => setShowSpeakerForm(false)}
        maxWidth="sm"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle sx={{ fontWeight: 600 }}>报名分享 🎤</DialogTitle>
        <DialogContent
          sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}
        >
          <TextField
            fullWidth
            label="你的名字"
            value={speakerForm.name}
            onChange={(e) =>
              setSpeakerForm((p) => ({ ...p, name: e.target.value }))
            }
            placeholder="如何称呼你？"
            required
          />
          <TextField
            fullWidth
            label="邮箱（用于发送确认邮件）"
            type="email"
            value={speakerForm.email}
            onChange={(e) =>
              setSpeakerForm((p) => ({ ...p, email: e.target.value }))
            }
            placeholder="your@email.com"
          />
          <TextField
            fullWidth
            label="分享主题"
            value={speakerForm.topic}
            onChange={(e) =>
              setSpeakerForm((p) => ({ ...p, topic: e.target.value }))
            }
            placeholder="你想聊什么？"
            required
          />
          <TextField
            fullWidth
            label="预计时长（可选）"
            value={speakerForm.duration}
            onChange={(e) =>
              setSpeakerForm((p) => ({ ...p, duration: e.target.value }))
            }
            placeholder="例：10分钟、15分钟"
          />
          <Typography variant="caption" color="text.secondary">
            如需取消或修改，请在微信群里知会下就行
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowSpeakerForm(false)}>取消</Button>
          <Button
            variant="contained"
            onClick={handleSpeakerSubmit}
            disabled={
              speakerSubmitting ||
              !speakerForm.name.trim() ||
              !speakerForm.topic.trim()
            }
          >
            {speakerSubmitting ? '提交中...' : '确认报名'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* 编辑本期内容 */}
      <Dialog
        open={showEpisodeEditor}
        onClose={() => setShowEpisodeEditor(false)}
        maxWidth="sm"
        fullWidth
        keepMounted
        disableEnforceFocus
      >
        <DialogTitle sx={{ fontWeight: 600 }}>
          编辑本期内容 {episode && `· EP${episode.episode_number}`}
        </DialogTitle>
        <DialogContent
          sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}
        >
          <TextField
            fullWidth
            label="本期主题"
            value={episodeThemeInput}
            onChange={(e) => setEpisodeThemeInput(e.target.value)}
            placeholder="例：看见自己的成长（留空则标题不显示副题）"
            helperText={`标题预览：${meetup?.title ?? ''}EP${episode?.episode_number ?? ''}${episodeThemeInput ? `：${episodeThemeInput}` : ''}`}
          />
          <TextField
            fullWidth
            multiline
            minRows={6}
            label="本期活动介绍"
            value={episodeDescInput}
            onChange={(e) => setEpisodeDescInput(e.target.value)}
            placeholder="描述本期的主题背景、讨论方向等，留空则显示系列默认介绍"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowEpisodeEditor(false)}>取消</Button>
          <Button
            variant="contained"
            onClick={handleSaveEpisodeTheme}
            disabled={episodeSaving}
          >
            {episodeSaving ? '保存中...' : '保存'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default MeetupDetail;
