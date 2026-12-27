import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import SimulationShell from '@/components/simulation/SimulationShell';
import { AUTH_COOKIE_NAME } from '@/lib/auth/cookies';
import { validateSessionToken } from '@/lib/auth/request';
import { isSimulationOwner } from '@/lib/auth/simulationOwner';

export const metadata = {
  title: 'Simulación IA · TrackStocks',
  robots: { index: false, follow: false },
};

/**
 * Simulación de inversión con modelos de IA: una sección privada de una sola cuenta, la de
 * SIMULATION_OWNER_EMAIL.
 *
 * El proxy ya ha exigido una cookie de sesión con un JWT válido. Aquí, en el servidor y antes de
 * enviar nada de la página, se valida la sesión entera contra la base de datos (usuario existente,
 * token no revocado) y se compara su email con el de la variable de entorno. A cualquier otra
 * cuenta se le responde 404, como si la ruta no existiera.
 */
export default async function SimulationPage() {
  const token = (await cookies()).get(AUTH_COOKIE_NAME)?.value ?? null;
  const session = await validateSessionToken(token);

  if (!session.ok || !isSimulationOwner(session.user.email)) {
    notFound();
  }

  return <SimulationShell />;
}
