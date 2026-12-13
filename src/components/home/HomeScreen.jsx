import { motion } from 'framer-motion'
import { firstName } from '../../lib/user'
import { useHomeData } from '../../hooks/useHomeData'
import { useFinanceData } from '../../hooks/useFinanceData'
import { useDayData } from '../../hooks/useDayData'
import { useGoogleCalendar } from '../../hooks/useGoogleCalendar'
import GreetingBlock from './GreetingBlock'
import TuDiaCard from './TuDiaCard'
import PhoneTuDia from './PhoneTuDia'
import PhoneSocial from './PhoneSocial'
import AccordionCard from './AccordionCard'
import usePhone from '../../hooks/usePhone'
import AttentionCard from './AttentionCard'
import WeeklySummaryCard from './WeeklySummaryCard'
import FinanceBlock from './FinanceBlock'
import InterventionsBlock from './InterventionsBlock'
import LatestNewsCard from './LatestNewsCard'
import CierraTuDiaCard from './CierraTuDiaCard'
import TeEsperanCard from './TeEsperanCard'
import TeamPulseCard from './TeamPulseCard'
import CommunityCard from './CommunityCard'
import HomePeople from './HomePeople'
import { Zone } from './CardHeader'

// Orchestrates a staggered reveal instead of the whole page fading in as one
// block — each section settles in slightly after the last. Only opacity/y
// live on these wrapper divs (never on an .ador-glass element directly): see
// NotificationCenter.jsx for why combining `transform` with `backdrop-filter`
// on the same element breaks the blur in Chromium.
const containerVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.12, delayChildren: 0.05 } },
}
// Inicio asks Google Calendar for the next two weeks (not the current
// week) so "Próxima reunión" still finds something on a Friday afternoon.
const nextTwoWeeks = () => {
  const start = new Date()
  const end = new Date(start.getTime() + 14 * 86400000)
  return { start, end }
}

// The next thing on your calendar: a meeting with other guests if there is
// one, otherwise your next timed event. All-day events (holidays,
// "vacaciones") aren't meetings. One that already started but hasn't ended
// counts — it shows as "ahora".
function pickNextMeeting(events) {
  const now = Date.now()
  const timed = events
    .filter((e) => !e.allDay && e.end && new Date(e.end).getTime() > now)
    .sort((a, b) => new Date(a.start) - new Date(b.start))
  const e = timed.find((x) => x.isMeeting) || timed[0]
  if (!e) return null
  return { title: e.title, start: new Date(e.start), inProgress: new Date(e.start).getTime() <= now, isMeeting: e.isMeeting, link: e.htmlLink, meet: e.meetLink || null }
}

const itemVariants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] } },
}

export default function HomeScreen({ user, onNavigate }) {
  const phone = usePhone()
  const { interventions } = useHomeData(user?.uid)
  // Same numbers as Finanzas (client payments + manual incomes).
  const finance = useFinanceData()
  const day = useDayData(user?.uid)
  const calendar = useGoogleCalendar(user?.uid, { initialRange: nextTwoWeeks })
  const nextMeeting = calendar.status === 'ready' ? pickNextMeeting(calendar.events) : null

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="show"
      className="ador-home mx-auto flex w-full max-w-[1680px] flex-col gap-10 px-4 pb-20 pt-6 md:px-8 lg:gap-12 lg:px-12 lg:pt-10"
    >
      <motion.div variants={itemVariants}>
        <GreetingBlock name={firstName(user)} doneToday={day.completedToday} totalToday={day.totalToday} />
      </motion.div>

      <Zone>
        {/* Escritorio: lo principal a la izquierda y, a su lado, lo que pide atención; así todo
            queda a la vista sin bajar. En teléfono es una sola columna. */}
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12 lg:gap-5">
          <motion.div variants={itemVariants} className="min-w-0 lg:col-span-8 lg:self-start">
            {phone ? (
              <PhoneTuDia user={user} nextMeeting={nextMeeting} calendarStatus={calendar.status} onNavigate={onNavigate} />
            ) : (
              <TuDiaCard user={user} events={calendar.status === 'ready' ? calendar.events : []} nextMeeting={nextMeeting} calendarStatus={calendar.status} onNavigate={onNavigate} />
            )}
          </motion.div>

          {/* Lo que pide atención: en escritorio comparte fila con Tu día y termina a su misma altura. */}
          <div className="order-last flex min-w-0 flex-col gap-3 lg:order-none lg:col-span-4 lg:gap-5">
            {phone ? (
              <>
                <motion.div variants={itemVariants}>
                  <AccordionCard title="Necesita tu atención" subtitle="Cobros, tareas y alertas" defaultOpen>
                    <AttentionCard finance={finance} uid={user?.uid} actorName={user?.displayName || user?.email?.split('@')[0]} onNavigate={onNavigate} />
                  </AccordionCard>
                </motion.div>
                <motion.div variants={itemVariants}>
                  <AccordionCard title="Resumen semanal" subtitle="Cómo va la semana">
                    <WeeklySummaryCard />
                  </AccordionCard>
                </motion.div>
              </>
            ) : (
              <>
                <motion.div variants={itemVariants}>
                  <AttentionCard finance={finance} uid={user?.uid} actorName={user?.displayName || user?.email?.split('@')[0]} onNavigate={onNavigate} />
                </motion.div>
                <motion.div variants={itemVariants} className="flex-1">
                  <WeeklySummaryCard />
                </motion.div>
              </>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-4 empty:hidden lg:col-span-12 lg:gap-5">
            <motion.div variants={itemVariants} className="empty:hidden">
              <CierraTuDiaCard user={user} />
            </motion.div>
            <HomePeople>
              <motion.div variants={itemVariants} className="empty:hidden">
                <TeEsperanCard uid={user?.uid} onNavigate={onNavigate} />
              </motion.div>
            </HomePeople>
            {phone && (
              <motion.div variants={itemVariants} className="empty:hidden">
                <PhoneSocial uid={user?.uid} onNavigate={onNavigate} />
              </motion.div>
            )}
          </div>
        </div>
      </Zone>

      <Zone title="La empresa" foldOnPhone>
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12 lg:gap-5 lg:[&:has(>div:last-child:empty)]:grid-cols-1">
          <motion.div variants={itemVariants} className="h-full lg:col-span-5">
            <FinanceBlock
              loading={!finance.loaded}
              hasData={finance.movements.length > 0}
              ingresosDelMes={finance.ingresosDelMes}
              ingresosDeltaPct={finance.ingresosDeltaPct}
              series={finance.series}
              onOpen={() => onNavigate?.('finanzas')}
            />
          </motion.div>
          <motion.div variants={itemVariants} className="h-full empty:hidden lg:col-span-7">
            <InterventionsBlock interventions={interventions} loading={!finance.loaded} />
          </motion.div>
        </div>
      </Zone>

      <Zone title="El equipo">
        <HomePeople>
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[5fr_4fr_3fr] lg:gap-5 lg:[&:has(>div:nth-child(2):empty)]:grid-cols-[6fr_5fr]">
            <motion.div variants={itemVariants} className="h-full">
              <TeamPulseCard user={user} onNavigate={onNavigate} />
            </motion.div>
            <motion.div variants={itemVariants} className="h-full empty:hidden">
              <LatestNewsCard uid={user?.uid} onNavigate={onNavigate} />
            </motion.div>
            <motion.div variants={itemVariants} className="h-full">
              <CommunityCard user={user} onNavigate={onNavigate} />
            </motion.div>
          </div>
        </HomePeople>
      </Zone>
    </motion.div>
  )
}
