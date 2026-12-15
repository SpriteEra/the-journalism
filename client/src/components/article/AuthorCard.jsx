import Link from "next/link";
import Image from "next/image"
import { generateSlug } from "@/utils/util";

const AuthorCard = ({ author, label = "लेखक के बारे में", className = "" }) => {
    if (!author || !author.fullName) return null;
    const { fullName, about, profile, username, designation } = author;

    return (
        <section
            aria-label={label}
            className={`flex items-start gap-3 lg:gap-4 rounded-xl border border-gray-200 bg-white p-3 lg:p-4 px-2 lg:px-3 shadow-[0px_0px_2px_0px_#0000001A] lg:shadow-[0px_0px_4px_0px_#0000001A]  sm:items-center sm:gap-5 lg:p-5 ${className}`}
        >
            <div className="relative size-21 lg:size-25 shrink-0 overflow-hidden rounded-full bg-gray-200 lg:size-36">
                <Image
                    src={profile || "/profile.webp"}
                    alt={fullName}
                    fill
                    sizes="(max-width: 1024px) 96px, 144px"
                    className="object-cover object-top"
                />
            </div>

            <div className="min-w-0 flex-1">
                <p className="text-xs lg:text-[15px]">{label}</p>


                <Link href={`/author/${generateSlug(username)}`} className={`text-2xl font-bold leading-normal text-black lg:text-3xl block transition-colors hover:text-primary`}>
                    {fullName}
                </Link>
                {designation && <p className="-mt-1 text-xs font-medium leading-normal text-primary">{designation}</p>}

                {about && (
                    <p className="lg:mt-1 line-clamp-2 text-sm leading-snug text-black/65 lg:text-lg lg:leading-6.25">
                        {about}
                    </p>
                )}
            </div>
        </section>
    );
};

export default AuthorCard;