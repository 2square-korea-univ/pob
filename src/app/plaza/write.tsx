import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { userMessage } from '@/api/client';
import { plazaApi } from '@/api/plaza';
import { Page } from '@/components/common/Page';
import { Text, TextInput } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { SceneStatusBar } from '@/components/hero';
import { useRequireAge } from '@/components/legal/AgeSheet';
import { MonthCalendar, TimeChips } from '@/components/plaza/DatePicker';
import { revealScroll } from '@/components/plaza/keyboardReveal';
import { PlazaDoor } from '@/components/plaza/PlazaDoor';
import { plazaErrorMessage } from '@/components/plaza/plazaMessage';
import { PlazaPhotoImage } from '@/components/plaza/PlazaPhotoImage';
import { Choice, ChoiceGroup, RegionSheet } from '@/components/plaza/PlazaSheets';
import { type LocalPhoto, pickPhotos } from '@/components/plaza/pickPhotos';
import { sentToast } from '@/components/plaza/plazaText';
import { type WriteForm, checkForm, emptyForm, formOf } from '@/components/plaza/writeForm';
import { useAppState } from '@/state/AppState';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';
import {
  canOfferLesson,
  canWritePlaza,
  HOBBIES,
  PLAZA_KINDS,
  PLAZA_KIND_LABEL,
  PLAZA_LIMITS,
  type PlazaPhoto,
  type RegionKey,
  plazaProblemMessage,
  regionName,
} from '../../../packages/shared/src';

type PhotoItem = { kind: 'local'; key: string; local: LocalPhoto } | { kind: 'remote'; key: string; photo: PlazaPhoto };

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' };

/** 글쓰기 화면 — 나이 구간을 고른 사람에게만 칸을 연다. 단추로 와도 주소로 바로 와도 여기서 묻고, 닫으면 돌아간다 */
export default function PlazaWriteScreen() {
  const { mode, profile } = useAppState();
  const requireAge = useRequireAge();
  const router = useRouter();
  // 연결 중에는 아직 나이를 모른다. 연결됐는데 구간 칸이 없으면 서버가 나이를 묻지 않는 때다 (바뀐 약관 시행 전)
  const band = profile.ageBand;
  const allowed = mode === 'offline' || (mode === 'online' && band === undefined) || canWritePlaza(band ?? null);
  // 한 번 연 칸은 묻는 동안에도 그대로 둔다 — 쓰던 글이 사라지지 않게
  const [open, setOpen] = useState(allowed);
  if (allowed && !open) setOpen(true);
  useEffect(() => {
    if (mode !== 'online' || allowed) return;
    let alive = true;
    void requireAge().then((ok) => {
      if (!alive || ok) return;
      if (router.canGoBack()) router.back();
      else router.replace('/plaza');
    });
    return () => {
      alive = false;
    };
  }, [mode, allowed, requireAge, router]);
  return <PlazaDoor>{open ? <PlazaWrite /> : <Page />}</PlazaDoor>;
}

/**
 * 광장에 글 올리기·고치기 — 종류(모임·대회·중고·과외), 취미, 제목, 언제·가격·과목, 동네(시·구), 본문, 사진 3장, 연락 방법.
 * 쓰는 동안 같은 규칙(packages/shared plaza.ts)으로 막힐 것·한 번 더 볼 것을 알려 준다. 서버가 다시 검사한다.
 * 글을 올려도 경험치·능력치·전리품은 그대로다.
 */
function PlazaWrite() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { showToast, profile } = useAppState();
  const { text } = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id: editId } = useLocalSearchParams<{ id?: string }>();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [form, setForm] = useState<WriteForm>(() => emptyForm('meetup', null));
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  /** 고른 뒤 줄이는 중인 사진 수 — 큰 사진은 몇 초 걸려서 자리를 먼저 보여 준다 */
  const [preparing, setPreparing] = useState(0);
  const [regionOpen, setRegionOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploaded = useRef(new Map<string, string>());
  const today = todayIso();

  // iOS: 키보드가 뜬 뒤 포커스한 칸이 아래 "광장에 올리기" 줄이나 키보드 뒤에 숨어 있으면 그만큼 올린다 (keyboardReveal)
  const scroll = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const action = useRef<View>(null);
  const revealFocused = useCallback((keyboardTop: number) => {
    const field = TextInput.State.currentlyFocusedInput();
    if (!field) return;
    field.measureInWindow((_x, y, _w, h) => {
      const place = (coverTop: number) => {
        const next = revealScroll(scrollY.current, y + h, coverTop);
        if (next !== null) scroll.current?.scrollTo({ y: next, animated: true });
      };
      if (action.current) action.current.measureInWindow((_ax, top) => place(Math.min(top, keyboardTop)));
      else place(keyboardTop);
    });
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const sub = Keyboard.addListener('keyboardDidShow', (e) => revealFocused(e.endCoordinates.screenY));
    return () => sub.remove();
  }, [revealFocused]);

  useEffect(() => {
    let alive = true;
    const work = editId
      ? Promise.all([plazaApi.post(editId), plazaApi.contact(editId)]).then(([{ post }, { contact }]) => {
          if (!alive) return;
          setForm({ ...formOf(post), contact });
          setPhotos(post.photos.map((photo) => ({ kind: 'remote', key: photo.id, photo })));
        })
      : plazaApi.me().then(({ me }) => {
          if (alive) setForm((f) => ({ ...f, region: f.region ?? me.region }));
        });
    work.then(
      () => alive && setLoad({ kind: 'ready' }),
      (e: unknown) => alive && setLoad({ kind: 'error', message: userMessage(e, '불러오지 못했어요. 잠시 뒤에 다시 해 주세요.') }),
    );
    return () => {
      alive = false;
    };
  }, [editId]);

  const patch = (p: Partial<WriteForm>) => setForm((f) => ({ ...f, ...p }));
  const check = checkForm(form);
  const canSend = !!check.draft && check.problems.length === 0 && !sending && preparing === 0;
  const timed = form.kind === 'meetup' || form.kind === 'race';
  const canOnline = form.kind !== 'used';
  const kinds = PLAZA_KINDS.filter((k) => k !== 'lesson' || profile.ageBand === undefined || canOfferLesson(profile.ageBand));

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/plaza');
  };

  const addPhotos = async () => {
    try {
      const picked = await pickPhotos(PLAZA_LIMITS.photos - photos.length, setPreparing);
      setPhotos((p) => [...p, ...picked.map((local): PhotoItem => ({ kind: 'local', key: local.key, local }))].slice(0, PLAZA_LIMITS.photos));
    } catch {
      showToast('사진을 불러오지 못했어요. 다른 사진으로 해 볼까요?');
    } finally {
      setPreparing(0);
    }
  };

  const send = async () => {
    if (!check.draft || !canSend) return;
    setSending(true);
    setError(null);
    try {
      const photoIds: string[] = [];
      for (const item of photos) {
        if (item.kind === 'remote') {
          photoIds.push(item.photo.id);
          continue;
        }
        const known = uploaded.current.get(item.key);
        const id = known ?? (await plazaApi.uploadPhoto(item.local.base64)).photo.id;
        uploaded.current.set(item.key, id);
        photoIds.push(id);
      }
      const draft = { ...check.draft, photoIds };
      const { post } = editId ? await plazaApi.update(editId, draft) : await plazaApi.create(draft);
      showToast(sentToast(post, !!editId));
      router.replace({ pathname: '/plaza/[id]', params: { id: post.id } });
    } catch (e) {
      setError(plazaErrorMessage(e, '올리지 못했어요. 잠시 뒤 다시 해 주세요.', text));
    } finally {
      setSending(false);
    }
  };

  const paddingTop = Math.max(insets.top, fSpace.sm);
  const bottom = Math.max(fSpace.md, insets.bottom + fSpace.xs);

  return (
    <Page>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <ScrollView
          ref={scroll}
          style={styles.fill}
          contentContainerStyle={[styles.content, { paddingTop, paddingBottom: fSpace.lg }]}
          keyboardShouldPersistTaps="handled"
          onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={32}
        >
          <View style={styles.top}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="쓰기를 그만두고 돌아가기"
              onPress={back}
              style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
            >
              <LineIcon name="close" size={24} />
            </Pressable>
            <Text style={fType.subheading} accessibilityRole="header">
              {editId ? '글 고치기' : '광장에 글 올리기'}
            </Text>
          </View>

          {load.kind === 'loading' ? <Text style={styles.note}>불러오는 중이에요</Text> : null}
          {load.kind === 'error' ? (
            <View style={styles.box}>
              <Text style={styles.note}>{load.message}</Text>
              <FButton size="sm" tone="line" label="돌아가기" onPress={back} />
            </View>
          ) : null}

          {load.kind === 'ready' ? (
            <>
              {editId ? null : (
                <Section label="어떤 글인가요?">
                  <ChoiceGroup
                    label="글 종류"
                    options={kinds.map((id) => ({ id, label: PLAZA_KIND_LABEL[id] }))}
                    value={form.kind}
                    onChange={(kind) => patch({ kind, online: false, price: '', free: false })}
                  />
                </Section>
              )}

              <Section label="취미">
                <ChoiceGroup
                  label="취미"
                  options={HOBBIES.map(({ id, name }) => ({ id, label: name }))}
                  value={form.hobbyId}
                  onChange={(hobbyId) => patch({ hobbyId })}
                />
              </Section>

              <Section label="제목" count={`${form.title.length}/${PLAZA_LIMITS.title}`}>
                <Field
                  value={form.title}
                  onChangeText={(title) => patch({ title })}
                  maxLength={PLAZA_LIMITS.title}
                  placeholder={PLACEHOLDER[form.kind]}
                  accessibilityLabel="제목"
                />
              </Section>

              {timed ? (
                <Section label="언제">
                  <MonthCalendar value={form.date} today={today} onChange={(date) => patch({ date })} />
                  <TimeChips value={form.time} onChange={(time) => patch({ time })} />
                </Section>
              ) : null}

              {form.kind === 'used' ? (
                <Section label="가격">
                  <View style={styles.inline}>
                    <View style={styles.fill}>
                      <Field
                        value={form.free ? '' : form.price}
                        onChangeText={(price) => patch({ price: price.replace(/[^\d]/g, ''), free: false })}
                        keyboardType="number-pad"
                        placeholder="원"
                        editable={!form.free}
                        accessibilityLabel="가격 (원)"
                      />
                    </View>
                    <Choice label="나눔" on={form.free} onPress={() => patch({ free: !form.free })} />
                  </View>
                </Section>
              ) : null}

              {form.kind === 'lesson' ? (
                <>
                  <Section label="과목">
                    <Field
                      value={form.subject}
                      onChangeText={(subject) => patch({ subject })}
                      maxLength={PLAZA_LIMITS.subject}
                      placeholder="예: 통기타 코드 잡기"
                      accessibilityLabel="과목"
                    />
                  </Section>
                  <Section label="수업료 (비워 두면 연락해서 정해요)">
                    <Field
                      value={form.price}
                      onChangeText={(price) => patch({ price: price.replace(/[^\d]/g, '') })}
                      keyboardType="number-pad"
                      placeholder="원"
                      accessibilityLabel="수업료 (원)"
                    />
                  </Section>
                </>
              ) : null}

              <Section label={form.kind === 'lesson' ? '방식과 동네' : '동네'}>
                {canOnline ? (
                  <ChoiceGroup
                    label="방식"
                    options={MEET_WAYS}
                    value={form.online ? 'online' : 'inPerson'}
                    onChange={(way) => patch({ online: way === 'online' })}
                  />
                ) : null}
                <View style={styles.inline}>
                  <LineIcon name="pin" size={18} color={fColors.muted} />
                  <Text style={[styles.note, styles.fill]}>
                    {form.region ? regionName(form.region) : form.online ? '온라인이라 동네 없이도 돼요' : '동네를 골라 주세요'}
                  </Text>
                  <FButton size="sm" tone="line" label={form.region ? '바꾸기' : '고르기'} onPress={() => setRegionOpen(true)} />
                </View>
                <Text style={styles.hint}>시·구까지만 적어요. 정확한 장소는 연락해서 정해요.</Text>
              </Section>

              <Section label="본문" count={`${form.body.length}/${PLAZA_LIMITS.body}`}>
                <Field
                  value={form.body}
                  onChangeText={(body) => patch({ body })}
                  maxLength={PLAZA_LIMITS.body}
                  multiline
                  placeholder="어떤 자리인지, 누구와 함께하면 좋을지 편하게 적어요."
                  accessibilityLabel="본문"
                />
              </Section>

              <Section label={`사진 (${photos.length}/${PLAZA_LIMITS.photos})`}>
                <View style={styles.photos}>
                  {photos.map((item, i) => (
                    <View key={item.key} style={styles.thumb}>
                      {item.kind === 'local' ? (
                        <Image source={{ uri: item.local.uri }} {...thumbProps(i)} />
                      ) : (
                        <PlazaPhotoImage photo={item.photo} {...thumbProps(i)} />
                      )}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`사진 ${i + 1} 빼기`}
                        onPress={() => setPhotos((p) => p.filter((x) => x.key !== item.key))}
                        hitSlop={8}
                        style={styles.thumbX}
                      >
                        <LineIcon name="close" size={16} color={fColors.onSolid} />
                      </Pressable>
                    </View>
                  ))}
                  {Array.from({ length: preparing }, (_, i) => (
                    <View key={`preparing-${i}`} style={[styles.thumb, styles.addThumb]} accessible accessibilityLabel="사진을 준비하는 중">
                      <ActivityIndicator color={fColors.ink2} />
                    </View>
                  ))}
                  {preparing === 0 && photos.length < PLAZA_LIMITS.photos ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="사진 더하기"
                      onPress={() => void addPhotos()}
                      style={({ pressed }) => [styles.thumb, styles.addThumb, pressed && styles.closePressed]}
                    >
                      <LineIcon name="plus" size={24} color={fColors.ink2} />
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.hint}>
                  사진은 운영자가 확인한 뒤에 모두에게 보여요. 사진 속 위치(GPS)·기기 정보는 지워요. 사진이 없으면 취미에 맞는 그림을 보여 줘요.
                </Text>
              </Section>

              <Section label="연락 방법">
                <Field
                  value={form.contact}
                  onChangeText={(contact) => patch({ contact })}
                  maxLength={PLAZA_LIMITS.contact}
                  placeholder="예: 오픈채팅 링크"
                  autoCapitalize="none"
                  accessibilityLabel="연락 방법"
                />
                <Text style={styles.hint}>&quot;연락하기&quot;를 누른 사람에게만 보여요. 본문에는 전화번호를 적지 않아요.</Text>
              </Section>

              {form.kind === 'lesson' ? (
                <Section label="성인 확인">
                  <Choice label="저는 성인(만 19세 이상)이에요" on={form.adult} onPress={() => patch({ adult: !form.adult })} />
                  <Text style={styles.hint}>
                    미성년자가 연락할 수 있어요. 미성년자와는 보호자를 거쳐 연락하고, 수업은 보호자가 아는 곳에서 해요.
                  </Text>
                </Section>
              ) : null}

              {check.problems.length > 0 ? (
                <View style={styles.box} accessibilityLiveRegion="polite">
                  {check.problems.map((p) => (
                    <Text key={`${p.kind}-${'what' in p ? p.what : p.word}`} style={styles.boxText}>
                      {plazaProblemMessage(p)}
                    </Text>
                  ))}
                </View>
              ) : null}
              {check.warnings.length > 0 ? (
                <View style={styles.box} accessibilityLiveRegion="polite">
                  <Text style={styles.boxTitle}>올려도 되지만 한 번 더 봐 주세요</Text>
                  {check.warnings.map((w) => (
                    <Text key={w.kind} style={styles.boxText}>
                      {w.message}
                    </Text>
                  ))}
                </View>
              ) : null}
              <Text style={styles.hint}>광장에 글을 올리거나 연락해도 경험치는 그대로예요. 모임에 다녀와 한 줄 남기면 그 기록이 모험이 돼요.</Text>
            </>
          ) : null}
        </ScrollView>

        {load.kind === 'ready' ? (
          <View ref={action} style={[styles.action, { paddingBottom: bottom }]}>
            {error ? (
              <Text style={styles.boxText} accessibilityRole="alert">
                {error}
              </Text>
            ) : preparing > 0 ? (
              <Text style={styles.hint}>사진을 준비하고 있어요</Text>
            ) : check.missing ? (
              <Text style={styles.hint}>{check.missing}</Text>
            ) : null}
            <FButton
              label={sending ? '올리는 중' : editId ? '고친 글 올리기' : '광장에 올리기'}
              disabled={!canSend}
              onPress={() => void send()}
            />
          </View>
        ) : null}
      </KeyboardAvoidingView>
      <SceneStatusBar />
      <RegionSheet
        key={`region-${regionOpen}`}
        visible={regionOpen}
        initial={form.region}
        onDone={(region: RegionKey) => {
          patch({ region });
          setRegionOpen(false);
        }}
        onClose={() => setRegionOpen(false)}
      />
    </Page>
  );
}

const MEET_WAYS = [
  { id: 'inPerson', label: '만나서' },
  { id: 'online', label: '온라인' },
] as const;

const thumbProps = (i: number) => ({ style: StyleSheet.absoluteFill, contentFit: 'cover', accessible: true, accessibilityLabel: `사진 ${i + 1}` }) as const;

const PLACEHOLDER = {
  meetup: '예: 금요일 밤 한강 7km 천천히 달려요',
  race: '예: 새봄 10K 같이 나가요',
  used: '예: 입문용 통기타와 케이스',
  lesson: '예: 통기타 1:1 첫 수업',
} as const;

function Section({ label, count, children }: { label: string; count?: string; children: React.ReactNode }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={fType.labelBold}>{label}</Text>
        {count ? <Text style={fType.micro}>{count}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...props}
      placeholderTextColor={fColors.muted}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      style={[styles.input, props.multiline && styles.inputMulti, focused && styles.inputFocus, props.editable === false && styles.inputOff]}
    />
  );
}

const THUMB = 88;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    paddingHorizontal: fSpace.md,
    gap: fSpace.md,
  },
  top: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  close: {
    width: 44,
    height: 44,
    marginLeft: -fSpace.sm,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closePressed: {
    backgroundColor: fColors.track,
  },
  section: {
    gap: fSpace.xs,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  input: {
    ...fType.body,
    minHeight: 48,
    paddingHorizontal: fSpace.sm,
    paddingVertical: fSpace.xs,
    borderRadius: fRadius.tile,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  inputMulti: {
    minHeight: 132,
    textAlignVertical: 'top',
  },
  inputFocus: {
    borderColor: fColors.focus,
  },
  inputOff: {
    backgroundColor: fColors.track,
  },
  note: {
    ...fType.label,
    color: fColors.ink2,
  },
  hint: {
    ...fType.caption,
  },
  photos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: fRadius.tile,
    overflow: 'hidden',
    backgroundColor: fColors.track,
  },
  addThumb: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: fColors.rule,
    borderStyle: 'dashed',
    backgroundColor: fColors.card,
  },
  thumbX: {
    position: 'absolute',
    top: fSpace['2xs'],
    right: fSpace['2xs'],
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.solid,
  },
  box: {
    gap: fSpace['2xs'],
    padding: fSpace.sm,
    borderRadius: fRadius.tile,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  boxTitle: {
    ...fType.labelBold,
  },
  boxText: {
    ...fType.label,
    color: fColors.ink,
  },
  action: {
    gap: fSpace.xs,
    paddingTop: fSpace.sm,
    paddingHorizontal: fSpace.md,
    backgroundColor: fColors.pageDeep,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
});
