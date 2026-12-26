/** Grey shapes that shimmer where data is still on its way, so the page keeps its layout while it loads. */
export const Sk = ({ w = '100%', h = 14, r = 8 }: { w?: number | string; h?: number; r?: number }) => <span className="sk" style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />;

export function DashSkeleton() {
  return (
    <div role="status" aria-label="Loading your numbers" aria-busy="true">
      <div className="kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="dcard kpi sk-card"><Sk w="70%" h={13} /><Sk w="45%" h={34} r={10} /><Sk w="85%" h={12} /><Sk w="60%" h={12} /></div>
        ))}
      </div>
      <div className="charts">
        {[0, 1].map((i) => <div key={i} className="dcard sk-card"><Sk w="55%" h={20} /><Sk w="80%" h={12} /><Sk h={150} r={14} /></div>)}
      </div>
    </div>
  );
}

export function RowsSkeleton({ n = 6 }: { n?: number }) {
  return (
    <div role="status" aria-label="Loading" aria-busy="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="sk-row"><Sk w={48} h={48} r={24} /><span className="sk-col"><Sk w={`${55 + (i * 13) % 30}%`} h={15} /><Sk w={`${35 + (i * 17) % 40}%`} h={12} /></span></div>
      ))}
    </div>
  );
}
