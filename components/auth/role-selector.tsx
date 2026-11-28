
type UserRole = "shipper" | "broker";

interface RoleSelectorProps {
  value: UserRole;
  onChange: (role: UserRole) => void;
}

const roles: {
  value: UserRole;
  description: string;
}[] = [
  {
    value: "shipper",
    description: "Transport your company's goods",
  },
  {
    value: "broker",
    description: "Submit loads for transportation",
  },
];

export function RoleSelector({
  value,
  onChange,
}: RoleSelectorProps) {
  return (
    <div>
      <label className="mb-2 block text-sm font-semibold text-gray-800">
        I want to register as
      </label>

      <div className="grid grid-cols-2 gap-3">
        {roles.map((role) => {
          const selected = value === role.value;

          return (
            <button
              key={role.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(role.value)}
              className={`rounded-xl border p-4 text-left transition ${
                selected
                  ? "border-[#f47c38] bg-orange-50"
                  : "border-gray-200 hover:border-gray-400"
              }`}
            >
              <span className="block font-semibold capitalize text-[#073b3a]">
                {role.value}
              </span>

              <span className="mt-1 block text-xs text-gray-600">
                {role.description}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
