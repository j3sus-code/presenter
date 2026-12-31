import logo from '../assets/logo.svg';

/** The Graceland mark: a tree with a cross for its trunk, inside an open ring. */
export const Mark = ({ size = 18 }: { size?: number }) => <img src={logo} width={size} height={size} alt="" draggable={false} />;
